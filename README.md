# Issam & Ali Work Tracker

A live workspace built from **Team Work Tracker Ali Issam - Modules v2**. Ali and Issam sign in, create tasks with every tracker field, and keep a timer on each task so effort stays current.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Sign in

| Person | Username | First password |
| --- | --- | --- |
| Ali Abdullah | `ali` | `ali-work` |
| Issam | `issam` | `issam-work` |

Change the password in **Settings** after the first login.

## What it covers

- Login for Ali and Issam
- **Workspace** with proper notes, focus sessions, tomorrow notes, and reminders
- **New task** with module, priority, status, dates, urgent flag, blocker, remarks, next action, and action type
- Automatic task IDs (`A-001`, `I-001`)
- Per-task timer: start, stop, session notes, manual time
- Dashboard counts for open, urgent, overdue, blocked, and updates awaiting acknowledgement
- Module pages under Tayseer: Header, Master landing page, HR, Finance, Procurement, Inventory, Operations, Documents, IT & Admin, AI, and Management
- System update register with acknowledgement
- Time report and CSV export
- Private workspace for each person: notes, focus time, today/tomorrow plans, and reminders

Data is stored in MongoDB Atlas, in the `work_tracker` database. The connection string lives in `.env` and is not committed.

## Daily cards

After sign-in, and again when the hour changes, the tracker opens five sliding cards: the last two ayahs of Surah Al-Baqarah, one ayah with its translation and tafsir, one short surah to memorize, Dua-e-Qunoot, and one hadith for the day. Quran text, the Sahih International translation, and Tafsir al-Muyassar come from AlQuran Cloud. The daily hadith comes from Sahih al-Bukhari or Sahih Muslim, with the Muhsin Khan or Abdul Hamid Siddiqui translation. When a narration is split across parts, or a later entry only continues the one before it, the card shows every part together. The hadith card also shows a short explanation of what that hadith states. When `NVIDIA_API_KEY` is set, the server also asks the configured NVIDIA model for a short English study note grounded in those sources. The key stays on the server and is not committed.

Set these in `.env` for local runs, and in the Vercel project environment for the live site:

- `NVIDIA_API_KEY`
- `NVIDIA_API_URL`
- `NVIDIA_MODEL`
- `NVIDIA_MAX_TOKENS`
- `NVIDIA_REASONING_EFFORT`
- `NVIDIA_TEMPERATURE`
- `NVIDIA_TOP_P`
