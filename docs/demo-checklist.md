# Evaluation-day checklist (5-minute demo)

Owner: Student 3 (demo setup). Graders do not debug: a failed step loses its mark, so everything is prepared before the TA arrives.

## The day before

- [ ] Full dress rehearsal on the **same laptop, phones and hotspot**, timed: under 5 minutes.
- [ ] Every phone can open the app through the hotspot (some hotspots isolate devices; if so, use another phone as the hotspot).
- [ ] `node tests/rubric/runAll.js` says 11/11 on both protocols.
- [ ] Accounts created on every phone. A group with at least 3 members exists ("Team 65").
- [ ] `docs/design-document.pdf` and `README.md` are in the repo on `main`.

## 15 minutes before the slot

- [ ] Laptop charged, on the hotspot. `cd server && npm run start:ws`. Dashboard open on the laptop screen: `http://localhost:3000/dashboard`.
- [ ] Every phone: **auto-lock set to 10 minutes or more** (iPhone: Settings → Display & Brightness → Auto-Lock; Android: Settings → Display → Screen timeout), charged, browser open on the app, logged in.
- [ ] Dashboard shows all 4 phones under "Who is online".
- [ ] A second terminal ready with `npm run start:http` typed but not run (Protocol B demo).
- [ ] A laptop browser tab ready to join mid-chat (simultaneous connections step).

## Order of the demo (who does what)

| Step | TA checks | Lead |
| --- | --- | --- |
| 1 | All clients connect: phones join by QR, count on dashboard; one phone closes the app and rejoins | Student 1 |
| 2 | Metrics: point at active connections, throughput, latency; TA connects/closes a phone and sends a burst | Student 3 |
| 3 | UI: switch between two chats on one phone, separate logs | Student 3 |
| 4 | Bi-directional circle A→B→C→D→A, then a B↔C conversation, a third phone shows nothing | Student 1 |
| 5 | Simultaneous: silent phone, laptop joins mid-chat, two phones send at once | Student 1 |
| 6 | Encapsulation: TA's special-character message, a few quick messages | Student 3 |
| 7 | Offline sync + no loss/duplication: airplane mode, numbered messages, back online without touching the app | Student 2 |
| 8 | Graceful close: close a tab / airplane mode, others keep chatting, count drops < 10 s | Student 1 |
| 9 | Registration: register, wrong password, second device history, server restart | Student 4 |
| 10 | Group chat: 3+ members, offline member, never in one-to-one chats | Student 4 |
| 11 | Protocol B: restart with `npm run start:http`, reload phones, send/receive/airplane mode; explain the difference | Student 2 |

## If something goes wrong

- A phone shows "offline – reconnecting" for more than a few seconds: bring the browser to the foreground; check the phone is still on the hotspot.
- The page does not load on a phone: firewall or client isolation (see README). Use the laptop browser as a fourth client meanwhile.
- Never edit code in front of the TA. Restarting the server is allowed.
