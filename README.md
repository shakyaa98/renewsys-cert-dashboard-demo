# PV module certification and BOM dashboard (demo copy)

A dashboard that answers two questions for a solar module maker: which bill-of-materials combinations are approved, and which certifications each plant holds.

I defined and tested this tool while working as Manager, R&D at RenewSys India. The code was written with Claude. This repository is a demo copy: **the company, people, suppliers, BOMs, certificates and ratings in it are all made up.** The working version and its data are not here.

![BOM view](docs/images/bom.png)

## What it does

- Finds approved BOMs by plant, product class, cell, encapsulant and maker, as a tree or a table.
- Shows certification status and BEE star ratings by plant and model.
- Reads one Excel workbook. Rows, columns and sheets can move or be renamed; the reader finds them by keywords.
- Updates from a shared workbook link twice a day, or by upload from an admin.
- Answers typed questions about the data, with or without an AI key.
- Sign-in with Microsoft or a personal password, an access list, admin rights and a sign-in log.

## Run it

Needs Node.js 22 or newer.

```
npm install
npm start
```

Open http://localhost:8899. The sign-in page needs an account on the access list: copy `selfhost/.env.example` to `selfhost/.env` and set `SSO_ALLOWED_EMAILS` and `ADMINS`.

`npm test` runs the workbook reader and the server routes against the files in `sample/`.

## Folders

| Folder | Contents |
| --- | --- |
| `public/` | Pages, styles and scripts |
| `lib/` | Workbook reader, sign-in, data source, question answering |
| `api/`, `netlify/` | Server routes |
| `selfhost/` | Runs the same code on any machine |
| `sample/` | Made-up workbooks for the demo and the tests |
| `scripts/` | Tests, local preview, built-in copy of the workbook |

## Use

Shown as a work sample. Not licensed for reuse or redistribution.
