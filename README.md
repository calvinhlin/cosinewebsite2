# Cosine website (cosinecorp.tech)

Static site for cosinecorp.tech. It shares its brand and core content with
cosine-energy.com but leads with the problem (combustion in industrial heat)
and explains the technology in plain language.

## Structure

```
index.html            Home: hero, the problem, our solution, applications, news, sponsors, contact
team/index.html       Team page  -> cosinecorp.tech/team/
thanks/index.html     Shown after a contact form submission when JavaScript is off
assets/css/style.css  All styling (brand colors are variables at the top)
assets/js/main.js     Hero wave, count-up numbers, news carousel, contact form, menu
assets/img/           Logo, team headshots, news photos, sponsor logos
CNAME                 Tells GitHub Pages to serve this repo at cosinecorp.tech
```

All links and asset paths are absolute (`/assets/...`), so the site must be
served from the domain root.

## Things to keep in sync

- **Problem statistics** (2/3, ~1/5, ~10%) come from the two sources linked
  under the stat cards. Update the numbers and the links together.
- **Solution metrics** (>95%, 1,000°C+, zero onsite combustion emissions) match
  cosine-energy.com. Change them in both places.
- **Contact form** posts to FormSubmit, which relays to the address in the
  form `action` in `index.html` and in `assets/js/main.js`. The first
  submission from this domain triggers a one-time activation email.

## Deploying to cosinecorp.tech (GitHub Pages)

This folder is its own site and needs its own GitHub repository, because a
GitHub Pages repo can serve only one custom domain.

1. Create a new empty public repo on GitHub (no README).
2. From this folder: `git init -b main`, commit, add the repo as `origin`, push.
3. In the repo: **Settings > Pages > Deploy from a branch**, `main` / root.
   The `CNAME` file sets the custom domain to cosinecorp.tech automatically.
4. At the registrar where you bought cosinecorp.tech, add DNS records:
   - `A` records for host `@`: `185.199.108.153`, `185.199.109.153`,
     `185.199.110.153`, `185.199.111.153`
   - `CNAME` record for host `www` pointing to `<your-github-username>.github.io`
5. Back in **Settings > Pages**, wait for the DNS check, then tick
   **Enforce HTTPS**.

## Local preview

```
python -m http.server 4174
```

Run it from this folder, then open http://localhost:4174.
