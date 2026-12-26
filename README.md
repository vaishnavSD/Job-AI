# JobPilot AI

One local website for managing your career profile, resumes, job discovery, tailored applications and application history.

## 1. Start the website

Install [Node.js 22 or newer](https://nodejs.org/en/download). No database server, npm dependencies or API key are required.

```bash
npm start
```

Open **http://localhost:3000** in your browser. Leave the terminal running.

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

## 6. Automatic preparation

Open **Automation settings**, enable scheduled job sync and resume preparation, set target roles, location, match threshold, interval and daily limit, then save.

While the server is running, the scheduler imports jobs and prepares a separate PDF for matching, not-yet-recorded jobs. Review the ready applications in the studio.

**Version 0.1 does not automatically submit applications.** Greenhouse and Lever public listing APIs do not grant a personal applicant unrestricted application submission access. An authorized submission integration, employer-form eligibility validation and confirmation handling are future work. No scraping, CAPTCHA bypass or stored platform passwords are used.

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
  public/           Single website (dashboard, profile, resumes, jobs, studio)
  test/             Engine and end-to-end API tests
  .env.example      Optional server configuration
  README.md         This guide
```
