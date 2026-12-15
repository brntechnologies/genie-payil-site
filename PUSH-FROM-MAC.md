# Push the Genie Payil website to GitHub from your Mac

The box GitHub token for brntechnologies is read-only, so this push has to
come from your Mac. The repo https://github.com/brntechnologies/genie-payil-site
exists and was empty when these commands were written (15 Nov 2026).

These commands assume the git bundle has been copied to
`~/genie-payil-site.bundle`.

## 1. Clone the bundle and point at GitHub

```bash
cd ~
git clone ~/genie-payil-site.bundle ~/genie-payil-site
cd ~/genie-payil-site
git checkout main
git remote set-url origin https://github.com/brntechnologies/genie-payil-site.git
git log --oneline
```

You should see commits on `main`, including `3cb6656` (the publish-ready
site) and `a038c50` (the earlier preview), plus the Hostinger notes and
these push commands.

## 2. Push (copy the whole block)

This pushes `main` if GitHub is still empty. If the remote already has
commits, it pushes a branch named `site/initial` instead. It does not
force-push.

```bash
cd ~/genie-payil-site
git remote set-url origin https://github.com/brntechnologies/genie-payil-site.git
if [ -z "$(git ls-remote --heads origin)" ]; then
  git push -u origin main
else
  git checkout -b site/initial
  git push -u origin site/initial
fi
```

Sign in with your GitHub account when asked. You were added as a
collaborator on this repo.

## What not to do

- Do not force-push, reset, or amend commits that have already been pushed.
- Do not push to a different repository.
