<!--
  Student 4's section of the 3-page design document. TA checks per feature:
  what it does (0.5), how it works + main design decision (0.5), known limits (0.5).
-->

## Feature 1: Registration and persistent storage

- **What it does:** users register and log in with a password; accounts, groups and every message are kept in an SQLite database, so history is available on any device and survives a server restart.
- **How it works:**
    - Passwords are hashed with **scrypt** (random 16-byte salt per user, N = 16384); only `scrypt$N$r$p$salt$hash` is stored, never the password.
    - Login returns a random 256-bit token; the phone sends it in `HELLO`, and the server accepts the connection only if the token belongs to that user.
    - **Main design decision:** a message is committed to the database (WAL, `synchronous = FULL`) **before** the server sends its ACK, so an ACK always means "on disk".
    - A second device starts with `SYNC {lastSeq: 0}` and receives the full history in order.
- **Known limits:** tokens do not expire (logout deletes them); no password reset; traffic is plain HTTP on the LAN, so passwords and messages are not encrypted in transit (HTTPS/TLS would fix this); SQLite has a single writer, which is plenty for a classroom but not for thousands of users.

## Feature 2: Group chat

- **What it does:** any user creates a group (name + members); members chat together; each member sees the group as its own chat log.
- **How it works:**
    - A group message is a normal ChatProto `MSG` with `group: <id>` instead of `to`; only members may send.
    - **Main design decision:** the message is stored **once**, with one row per recipient in `message_recipients`, and is not copied per member. Each member receives it live, or later through its own SYNC cursor, so an offline member gets every missed group message exactly once.
    - The app files every message carrying `group` under that group's log, so group messages never appear in one-to-one chats.
- **Known limits:** members cannot be added or removed after creation; there is no group admin; a member learns about a new group when its first message arrives (or on the next login).
