import sqlite3
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

from shared.orders import Status

SCHEMA = """
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    customer TEXT NOT NULL,
    drink TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
    order_id TEXT NOT NULL REFERENCES orders(id),
    id INTEGER NOT NULL,
    status TEXT NOT NULL,
    PRIMARY KEY (order_id, id)
);
"""


@dataclass(frozen=True)
class Order:
    id: str
    number: int
    customer: str
    drink: str
    status: Status
    version: int

    @classmethod
    def from_row(cls, row: sqlite3.Row) -> "Order":
        return cls(
            row["id"], row["number"], row["customer"], row["drink"],
            Status(row["status"]), row["version"],
        )


class StaleOrder(Exception):
    """A newer order version has already been committed."""


class Store:
    def __init__(self, path: Path):
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.execute("PRAGMA journal_mode = WAL")
        self.db.executescript(SCHEMA)

    def get(self, order_id: str) -> Order:
        row = self.db.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if row is None:
            raise KeyError(order_id)
        return Order.from_row(row)

    def list_orders(self) -> list[Order]:
        return [
            Order.from_row(row)
            for row in self.db.execute("SELECT * FROM orders ORDER BY number DESC")
        ]

    def create(self, customer: str, drink: str) -> Order:
        order_id = uuid4().hex
        with self.db:
            self.db.execute(
                """INSERT INTO orders (id, number, customer, drink, status, version)
                   VALUES (?, (SELECT COALESCE(MAX(number), 100) + 1 FROM orders), ?, ?, ?, 1)""",
                (order_id, customer, drink, Status.RECEIVED),
            )
            self.db.execute(
                "INSERT INTO events VALUES (?, 1, ?)", (order_id, Status.RECEIVED)
            )
        return self.get(order_id)

    def advance(self, order_id: str, expected_version: int) -> Order:
        order = self.get(order_id)
        if expected_version != order.version:
            raise StaleOrder
        status = order.status.advance()
        with self.db:
            updated = self.db.execute(
                "UPDATE orders SET status = ?, version = version + 1 WHERE id = ? AND version = ?",
                (status, order_id, expected_version),
            )
            if updated.rowcount != 1:
                raise StaleOrder
            self.db.execute(
                "INSERT INTO events VALUES (?, ?, ?)", (order_id, order.version + 1, status)
            )
        return self.get(order_id)

    def events_after(self, order_id: str, cursor: int) -> list[tuple[int, Status]]:
        return [
            (row["id"], Status(row["status"]))
            for row in self.db.execute(
                "SELECT id, status FROM events WHERE order_id = ? AND id > ? ORDER BY id",
                (order_id, cursor),
            )
        ]
