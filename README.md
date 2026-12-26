# JobPilot AI

One local website for managing your career profile, resumes, job discovery, tailored applications and application history.

## 1. Start the website

Install [Node.js 22 or newer](https://nodejs.org/en/download). No database server, npm dependencies or API key are required.

```bash
npm start
```

Open **http://localhost:3000** in your browser. Leave the terminal running.

## Cloudflare frontend + local backend (v0.3)

**Live frontend:** [JobPilot AI](https://jobpilot-ai.22-vaishnav-dhanwate.workers.dev/)

The `public/` directory can be hosted as **Cloudflare Workers Static Assets**. Only HTML, CSS and JS are published. The Node server, your profile, resumes, job records and scheduler remain on your PC. No public backend tunnel is needed.

1. Clone or update the GitHub project on your own computer.
2. Install Node.js 22+ and open a terminal in the project directory. If you don't have a `.env` file, copy `.env.example` to `.env` (Windows PowerShell: `Copy-Item .env.example .env`; macOS/Linux: `cp .env.example .env`).
3. Set `JOBPILOT_FRONTEND_ORIGIN` in `.env` to your exact Cloudflare website origin, `https://jobpilot-ai.22-vaishnav-dhanwate.workers.dev` (no trailing slash). Keep `PORT=3000`.
4. Run `node --env-file=.env server.mjs`. The terminal prints a private connection token if you haven't provided `JOBPILOT_LOCAL_TOKEN`. Optional: generate a persistent token locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and save it **only** to your local `.env`.
5. Open the deployed Cloudflare website in a browser **on the same computer** and paste the token. Allow local network access if your browser prompts. Keep the backend terminal running.
6. If the browser doesn't permit HTTPS-to-loopback requests or the local network permission is blocked, use `http://localhost:3000` instead. The hosted frontend cannot connect to another device's loopback address. PDF downloads are authenticated and performed locally.

The backend allows the exact configured HTTPS frontend origin only, requires a bearer token on cross-origin API requests, and binds to loopback. Never expose its port on the internet or upload `.env` or `data/` to Cloudflare. Closing/disconnecting the frontend does not stop the local scheduler; disable automation separately or stop the local server.

For deploying/redeploying the frontend manually, use Cloudflare's dashboard **Workers & Pages → Create → Upload static assets**, or the direct upload API with the files in `public/`. Do not deploy the repository root or Node backend.

## 2. Set up your profile and resumes

1. Open **My profile**. Enter your name, email and professional summary. Add skills, education, experience, internships, projects, certificates and other records. Save.
2. Open **Resume manager → Create resume**. Choose a target role, summary and profile records. Set it as the default base resume if desired.
3. Edit or archive a resume anytime. Every save creates a new downloadable PDF version; previously submitted copies remain unchanged.

## 3. Collect jobs

Open **Job platforms** and add companies from Greenhouse or Lever. Enter a company's public careers board identifier.

| Source | Example URL structure | Board identifier |
|---|---|---|
| Greenhouse | `https://boards.greenhouse.io/company-slug` | `company-slug` |
| Lever | `https://jobs.lever.co/company-slug` | `company-slug` |

Use **Connect all boards** in the Recommended software hiring boards section to connect six verified public company boards (DeepIntent, Lynx Analytics, NiCE, Entrata, Zimperium and Cin7). Connecting only adds sources; it does not send applications. These boards include roles at different experience levels, so review requirements before applying.

Click **Sync jobs** to import listings. Real company slugs can be found on their careers pages. Public feeds can change or fail; per-source errors are shown on the platform page.

For LinkedIn, Naukri, Indeed or another site, open **Discover jobs → Import a job from any platform** and paste the job title, employer, description and original application URL.

## 4. Tailor and apply

1. In **Discover jobs**, choose a job and click **Tailor resume**. The engine ranks verified profile facts against the job description, prioritizes relevant skills and projects, and creates a unique PDF.
2. In **Application studio**, check the job description, matched skills, unmatched keywords and customized resume. Edit the summary if needed.
3. Open **View exact PDF**, download it using your PDF viewer, then select **Open application**. Submit that PDF using the employer's application form.
4. Once submitted, confirm **Mark as applied**. Add a receipt or confirmation note if available.
5. In **My applications**, search by company, job or resume, view the exact saved PDF and update statuses.

The keyword coverage score is a local ranking aid, not an employer ATS score or proof of eligibility. Review all requirements, resume facts and application questions before submission.

## 5. Optional AI ranking

The default local engine works without an AI provider. To let OpenAI rank the verified resume facts:

- Copy `.env.example` to `.env`, then set `OPENAI_API_KEY` to your own API key.
- Run:

```bash
node --env-file=.env server.mjs
```

The key is used only on the server. The job description and resume facts are sent to OpenAI, which returns a ranking of existing record IDs; the engine ignores unrecognized IDs. Contact fields are excluded from the request, but avoid putting sensitive details into profile fact descriptions. API charges may apply. If the request fails, the app uses local ranking.

## 6. Automatic preparation and submission

Open **Automation settings**, enable scheduled job sync and resume preparation, set target roles, location, match threshold, interval and daily limit, then save.

While the server is running, the scheduler imports jobs and prepares a separate PDF for matching, not-yet-recorded jobs. Review the ready applications in the studio.

### Authorized automatic submission (v0.2)

JobPilot supports the authenticated **Greenhouse Job Board** and **Lever Postings** submission APIs. Public listing access is not submission permission; a key issued by the employer or its authorized administrator is required. Normal job-seeker accounts do not provide these API keys. Do not use credentials obtained without permission.

1. Copy `.env.example` to `.env`. Configure `JOBPILOT_AUTHORIZED_BOARDS` as a JSON array. Example (placeholders only):

   ```dotenv
   JOBPILOT_AUTHORIZED_BOARDS='[{"platform":"Greenhouse","board":"company-slug","key":"AUTHORIZED_KEY","authorized":true,"scheduled":true,"approvedPostings":["123456"]},{"platform":"Lever","board":"another-company","key":"AUTHORIZED_KEY","authorized":true,"scheduled":true,"approvedPostings":["posting-id"]}]'
   ```

   Obtain the exact posting IDs from the employer's published URLs or API. Only list postings for which you have checked the job eligibility, the applicant's details, the employer's consent requirements and form fields. For Lever, the employer must confirm the posting accepts name, email, optional phone and PDF without extra required data or consent. Do not allowlist postings with additional forms. Both API integrations currently support global endpoints only.

2. Start with `node --env-file=.env server.mjs`. Connect and sync the corresponding boards in **Job platforms**.
3. **One-click submission:** prepare a resume, review the job and exact PDF in **Application studio**, confirm the declaration and click **Submit automatically**. Greenhouse checks the live form and refuses extra or required unsupported fields; Lever is limited to explicitly allowlisted, administrator-verified postings.
4. **Scheduled automatic submission:** enable both preparation and submission in **Automation settings**, enter target job titles, set daily limits and confirm authorization. With `scheduled:true` and exact `approvedPostings` configured, matching automatically prepared applications are sent without another click. Use **Run automation now** to start a run. Stop by disabling automatic submission (an already-started network request cannot be recalled).
5. View status and the exact saved PDF in **My applications**. A verified API acceptance marks the application Applied; an uncertain response is Unverified. A failure or ambiguous response is never automatically retried. Verify the employer portal or confirmation email before any further application.

Credentials remain server-side and are neither returned to the website nor saved to the database. Each submission attempt is persisted before sending and the associated PDF is locked. A server restart during a submission records an unverified outcome. Unsupported questions and consent requirements must be completed on the employer website. LinkedIn, Naukri, Indeed and other sites remain manual; no CAPTCHA bypass or scraping is used.

**Live submission is not verified here**: tests mock both providers and do not submit real applications. Without an employer-authorized key you can still prepare resumes automatically and apply manually.


## 7. Data and testing

- Tech: Node.js, HTML/CSS/JavaScript, local JSON persistence, lightweight PDF generation. This dependency-free MVP uses a local server rather than the larger proposed React/MongoDB stack.
- Data is stored in `data/state.json`, ignored by Git. Back up this folder privately. Archived resumes and submitted snapshots are intentionally retained.
- Local-only server binds to `127.0.0.1`, with no multi-user authentication. Do not expose it publicly. For remote deployment, add authentication, HTTPS and secure storage first.
- PDF generation currently uses basic Latin text; non-Latin characters may be replaced. Verify your PDF before submitting.
- Use `npm test` for the automated engine and server tests. Feed tests use mock responses; live feed and AI access depend on your network and credentials.
- API docs: [Greenhouse Job Board API](https://developers.greenhouse.io/job-board.html), [Lever Postings API](https://github.com/lever/postings-api).

## Project layout

```
JobPilot-AI/
  server.mjs        Local API, storage and scheduler
  engine.mjs        Job feeds, matching, AI ranking and PDF snapshots
  submission.mjs    Authorized Greenhouse/Lever submission adapters
  public/           Single website (dashboard, profile, resumes, jobs, studio)
  test/             Engine and end-to-end API tests
  .env.example      Optional server configuration
  README.md         This guide
```
