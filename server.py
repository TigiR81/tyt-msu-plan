#!/usr/bin/env python3
"""
TYT / MSÜ Çalışma & Spor Planlayıcısı — Backend Sunucusu
- SQLite veritabanı (planner.db)
- Tek hesap (id = 1 zorunlu) + PBKDF2-HMAC-SHA256 şifre hashleme
- Kalıcı Brute-Force koruması (IP + global kademeli kilitleme + gecikme)
- HttpOnly oturum çerezleri (sessions tablosu)
- Statik dosya servisi (index.html, styles.css, app.js, PWA dosyaları)
"""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from datetime import datetime, timezone
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("PLANNER_DB_PATH", os.path.join(BASE_DIR, "planner.db"))
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "8000"))

SESSION_COOKIE = "tyt_msu_session"
SESSION_TTL_SECONDS = 30 * 24 * 3600  # 30 gün
PBKDF2_ITERATIONS = 310_000

# Kademeli Brute-Force kilitleme kuralları
LOCKOUT_STEPS = [
    (10, 900),  # 10+ hata -> 15 dk
    (8, 300),   # 8+ hata  -> 5 dk
    (5, 60),    # 5+ hata  -> 1 dk
]

DB_LOCK = threading.Lock()


def utc_now_iso():
    return datetime.now(timezone.utc).isoformat()


def get_db():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with DB_LOCK, get_db() as conn:
        conn.executescript(
            """
            PRAGMA journal_mode=WAL;

            CREATE TABLE IF NOT EXISTS auth_account (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                password_hash TEXT NOT NULL,
                salt TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                expires_at REAL NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS login_attempts (
                ip TEXT PRIMARY KEY,
                failed_count INTEGER NOT NULL DEFAULT 0,
                locked_until REAL NOT NULL DEFAULT 0,
                last_attempt REAL NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS planner_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                state_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            """
        )


def hash_password(password: str, salt_hex: str) -> str:
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        bytes.fromhex(salt_hex),
        PBKDF2_ITERATIONS,
    )
    return dk.hex()


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def is_account_initialized() -> bool:
    with DB_LOCK, get_db() as conn:
        row = conn.execute("SELECT 1 FROM auth_account WHERE id = 1").fetchone()
        return row is not None


def get_lockout_remaining(ip: str) -> int:
    now = time.time()
    with DB_LOCK, get_db() as conn:
        rows = conn.execute(
            "SELECT locked_until FROM login_attempts WHERE ip IN (?, '__global__')",
            (ip,),
        ).fetchall()
    max_until = max((r["locked_until"] for r in rows), default=0)
    return max(0, int(max_until - now))


def record_failed_attempt(ip: str) -> tuple[int, int]:
    """Başarısız denemeyi kaydeder, (kalan_deneme, kilit_suresi_sn) döner."""
    now = time.time()
    lock_seconds = 0
    ip_count = 0

    with DB_LOCK, get_db() as conn:
        for key in (ip, "__global__"):
            row = conn.execute(
                "SELECT failed_count, last_attempt FROM login_attempts WHERE ip = ?",
                (key,),
            ).fetchone()
            # 30 dakikadan eskiyse sayacı sıfırla
            prev_count = 0
            if row and (now - row["last_attempt"]) < 1800:
                prev_count = row["failed_count"]

            new_count = prev_count + 1
            if key == ip:
                ip_count = new_count

            key_lock = 0
            for threshold, duration in LOCKOUT_STEPS:
                if new_count >= threshold:
                    key_lock = duration
                    break

            locked_until = now + key_lock if key_lock > 0 else 0
            lock_seconds = max(lock_seconds, key_lock)

            conn.execute(
                """
                INSERT INTO login_attempts (ip, failed_count, locked_until, last_attempt)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(ip) DO UPDATE SET
                    failed_count = excluded.failed_count,
                    locked_until = excluded.locked_until,
                    last_attempt = excluded.last_attempt
                """,
                (key, new_count, locked_until, now),
            )

    remaining_before_lock = max(0, 5 - ip_count)
    return remaining_before_lock, lock_seconds


def clear_failed_attempts(ip: str):
    with DB_LOCK, get_db() as conn:
        conn.execute(
            "DELETE FROM login_attempts WHERE ip IN (?, '__global__')",
            (ip,),
        )


def create_session() -> str:
    raw_token = secrets.token_urlsafe(32)
    t_hash = hash_token(raw_token)
    expires_at = time.time() + SESSION_TTL_SECONDS
    with DB_LOCK, get_db() as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at < ?", (time.time(),))
        conn.execute(
            "INSERT INTO sessions (token_hash, expires_at, created_at) VALUES (?, ?, ?)",
            (t_hash, expires_at, utc_now_iso()),
        )
    return raw_token


def verify_session(raw_token: str | None) -> bool:
    if not raw_token:
        return False
    t_hash = hash_token(raw_token)
    now = time.time()
    with DB_LOCK, get_db() as conn:
        row = conn.execute(
            "SELECT expires_at FROM sessions WHERE token_hash = ?",
            (t_hash,),
        ).fetchone()
        if not row:
            return False
        if row["expires_at"] < now:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (t_hash,))
            return False
        return True


def delete_session(raw_token: str | None):
    if not raw_token:
        return
    t_hash = hash_token(raw_token)
    with DB_LOCK, get_db() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (t_hash,))


class PlannerRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        # Temiz sunucu logu
        print(f"[{datetime.now().strftime('%H:%M:%S')}] {self.address_string()} - {format % args}")

    def get_client_ip(self) -> str:
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return self.client_address[0]

    def get_session_token(self) -> str | None:
        raw_cookie = self.headers.get("Cookie")
        if not raw_cookie:
            return None
        jar = cookies.SimpleCookie()
        try:
            jar.load(raw_cookie)
        except Exception:
            return None
        morsel = jar.get(SESSION_COOKIE)
        return morsel.value if morsel else None

    def read_json_body(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 2_000_000:
                return None
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return None

    def send_json(self, status_code: int, payload: dict, extra_headers: dict | None = None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def build_session_cookie(self, raw_token: str, max_age: int = SESSION_TTL_SECONDS) -> str:
        is_https = (
            self.headers.get("X-Forwarded-Proto", "").lower() == "https"
            or os.environ.get("COOKIE_SECURE", "").lower() == "true"
        )
        parts = [
            f"{SESSION_COOKIE}={raw_token}",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            f"Max-Age={max_age}",
        ]
        if is_https:
            parts.append("Secure")
        return "; ".join(parts)

    def end_headers(self):
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        super().end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        # Veritabanı ve sunucu dosyalarının dışarıdan indirilmesini engelle
        if path.endswith(".db") or path.endswith(".db-wal") or path.endswith(".db-shm") or path.endswith(".py"):
            self.send_json(403, {"error": "Erişim engellendi."})
            return

        if path == "/api/auth/status":
            ip = self.get_client_ip()
            initialized = is_account_initialized()
            authenticated = initialized and verify_session(self.get_session_token())
            locked_seconds = get_lockout_remaining(ip) if initialized and not authenticated else 0
            self.send_json(
                200,
                {
                    "initialized": initialized,
                    "authenticated": authenticated,
                    "lockedSeconds": locked_seconds,
                },
            )
            return

        if path == "/api/state":
            if not verify_session(self.get_session_token()):
                self.send_json(401, {"error": "Oturum gerekli."})
                return
            with DB_LOCK, get_db() as conn:
                row = conn.execute("SELECT state_json, updated_at FROM planner_state WHERE id = 1").fetchone()
            if not row:
                self.send_json(200, {"state": None, "updatedAt": None})
                return
            self.send_json(200, {"state": json.loads(row["state_json"]), "updatedAt": row["updated_at"]})
            return

        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path

        if path == "/api/auth/setup":
            if is_account_initialized():
                self.send_json(409, {"error": "Tek hesap zaten oluşturulmuş. Yeni hesap açılamaz."})
                return
            body = self.read_json_body()
            password = (body or {}).get("password", "")
            if not isinstance(password, str) or len(password) < 6:
                self.send_json(400, {"error": "Şifre en az 6 karakter olmalıdır."})
                return
            salt = secrets.token_hex(16)
            pw_hash = hash_password(password, salt)
            try:
                with DB_LOCK, get_db() as conn:
                    conn.execute(
                        "INSERT INTO auth_account (id, password_hash, salt, created_at) VALUES (1, ?, ?, ?)",
                        (pw_hash, salt, utc_now_iso()),
                    )
            except sqlite3.IntegrityError:
                self.send_json(409, {"error": "Tek hesap zaten oluşturulmuş."})
                return

            token = create_session()
            self.send_json(
                201,
                {"ok": True, "message": "Tek hesap oluşturuldu ve giriş yapıldı."},
                {"Set-Cookie": self.build_session_cookie(token)},
            )
            return

        if path == "/api/auth/login":
            if not is_account_initialized():
                self.send_json(400, {"error": "Önce ilk şifreyi oluşturmalısınız."})
                return

            ip = self.get_client_ip()
            locked_sec = get_lockout_remaining(ip)
            if locked_sec > 0:
                self.send_json(
                    429,
                    {
                        "error": f"Çok fazla hatalı deneme. {locked_sec} saniye sonra tekrar deneyin.",
                        "lockedSeconds": locked_sec,
                    },
                )
                return

            body = self.read_json_body()
            password = (body or {}).get("password", "")
            if not isinstance(password, str) or not password:
                self.send_json(400, {"error": "Şifre boş olamaz."})
                return

            with DB_LOCK, get_db() as conn:
                row = conn.execute("SELECT password_hash, salt FROM auth_account WHERE id = 1").fetchone()

            expected_hash = row["password_hash"]
            computed_hash = hash_password(password, row["salt"])

            if not hmac.compare_digest(expected_hash, computed_hash):
                time.sleep(0.45)  # Brute-force yavaşlatma
                rem_tries, lock_sec = record_failed_attempt(ip)
                if lock_sec > 0:
                    self.send_json(
                        429,
                        {
                            "error": f"Çok fazla hatalı deneme! Hesap {lock_sec} saniye kilitlendi.",
                            "lockedSeconds": lock_sec,
                        },
                    )
                else:
                    self.send_json(
                        401,
                        {
                            "error": f"Hatalı şifre. Kalan deneme hakkı: {rem_tries}",
                            "remainingAttempts": rem_tries,
                        },
                    )
                return

            clear_failed_attempts(ip)
            token = create_session()
            self.send_json(
                200,
                {"ok": True},
                {"Set-Cookie": self.build_session_cookie(token)},
            )
            return

        if path == "/api/auth/logout":
            delete_session(self.get_session_token())
            self.send_json(
                200,
                {"ok": True},
                {"Set-Cookie": self.build_session_cookie("", max_age=0)},
            )
            return

        if path == "/api/auth/change-password":
            if not verify_session(self.get_session_token()):
                self.send_json(401, {"error": "Oturum gerekli."})
                return
            body = self.read_json_body() or {}
            current_pw = body.get("currentPassword", "")
            new_pw = body.get("newPassword", "")
            if not isinstance(new_pw, str) or len(new_pw) < 6:
                self.send_json(400, {"error": "Yeni şifre en az 6 karakter olmalıdır."})
                return

            with DB_LOCK, get_db() as conn:
                row = conn.execute("SELECT password_hash, salt FROM auth_account WHERE id = 1").fetchone()
                if not hmac.compare_digest(row["password_hash"], hash_password(current_pw, row["salt"])):
                    time.sleep(0.45)
                    self.send_json(401, {"error": "Mevcut şifre hatalı."})
                    return
                new_salt = secrets.token_hex(16)
                new_hash = hash_password(new_pw, new_salt)
                conn.execute(
                    "UPDATE auth_account SET password_hash = ?, salt = ? WHERE id = 1",
                    (new_hash, new_salt),
                )
            self.send_json(200, {"ok": True, "message": "Şifre güncellendi."})
            return

        self.send_json(404, {"error": "Bulunamadı."})

    def do_PUT(self):
        path = urlparse(self.path).path

        if path == "/api/state":
            if not verify_session(self.get_session_token()):
                self.send_json(401, {"error": "Oturum gerekli."})
                return
            body = self.read_json_body()
            if not body or "state" not in body or not isinstance(body["state"], dict):
                self.send_json(400, {"error": "Geçersiz veri."})
                return
            now_iso = utc_now_iso()
            serialized = json.dumps(body["state"], ensure_ascii=False)
            with DB_LOCK, get_db() as conn:
                conn.execute(
                    """
                    INSERT INTO planner_state (id, state_json, updated_at)
                    VALUES (1, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        state_json = excluded.state_json,
                        updated_at = excluded.updated_at
                    """,
                    (serialized, now_iso),
                )
            self.send_json(200, {"ok": True, "updatedAt": now_iso})
            return

        self.send_json(404, {"error": "Bulunamadı."})


def main():
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), PlannerRequestHandler)
    print(f"TYT/MSÜ Planlayıcı sunucusu çalışıyor: http://{HOST}:{PORT}")
    print(f"Veritabanı: {DB_PATH}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nSunucu kapatılıyor...")
        server.server_close()


if __name__ == "__main__":
    main()
