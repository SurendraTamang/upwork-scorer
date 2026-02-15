import aiosqlite
from pathlib import Path

DB_PATH = Path(__file__).parent / "upwork_scorer.db"


async def get_db():
    db = await aiosqlite.connect(DB_PATH)
    db.row_factory = aiosqlite.Row
    return db


async def init_db():
    db = await get_db()
    await db.executescript("""
        CREATE TABLE IF NOT EXISTS waitlist (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS score_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            extension_id TEXT NOT NULL,
            job_url TEXT,
            total_score INTEGER,
            grade TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            extension_id TEXT UNIQUE NOT NULL,
            scores_today INTEGER DEFAULT 0,
            last_score_date TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    await db.commit()
    await db.close()


async def add_to_waitlist(email: str) -> bool:
    db = await get_db()
    try:
        await db.execute("INSERT INTO waitlist (email) VALUES (?)", (email,))
        await db.commit()
        return True
    except aiosqlite.IntegrityError:
        return False
    finally:
        await db.close()


async def log_score(extension_id: str, job_url: str, total_score: int, grade: str):
    db = await get_db()
    await db.execute(
        "INSERT INTO score_log (extension_id, job_url, total_score, grade) VALUES (?, ?, ?, ?)",
        (extension_id, job_url, total_score, grade),
    )
    await db.commit()
    await db.close()


async def check_rate_limit(extension_id: str, daily_limit: int = 5) -> tuple[bool, int]:
    db = await get_db()
    try:
        cursor = await db.execute(
            "SELECT scores_today, last_score_date FROM users WHERE extension_id = ?",
            (extension_id,),
        )
        row = await cursor.fetchone()
        today = __import__("datetime").date.today().isoformat()

        if row is None:
            await db.execute(
                "INSERT INTO users (extension_id, scores_today, last_score_date) VALUES (?, 1, ?)",
                (extension_id, today),
            )
            await db.commit()
            return True, daily_limit - 1

        if row["last_score_date"] != today:
            await db.execute(
                "UPDATE users SET scores_today = 1, last_score_date = ? WHERE extension_id = ?",
                (today, extension_id),
            )
            await db.commit()
            return True, daily_limit - 1

        if row["scores_today"] >= daily_limit:
            return False, 0

        await db.execute(
            "UPDATE users SET scores_today = scores_today + 1 WHERE extension_id = ?",
            (extension_id,),
        )
        await db.commit()
        return True, daily_limit - row["scores_today"] - 1
    finally:
        await db.close()
