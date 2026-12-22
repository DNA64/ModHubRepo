# MMC Central Repository for Hakchi2 CE

    WORK IN PROGRESS: This repository is still under development and is not ready for use.

A shared repository of mods and games for the classic mini consoles, in two
package formats side by side. Authors submit packages by pull request; every
pull request is checked automatically, and merged packages are published. More
information to follow..

| | `.hmod` mods and `.clvg` games | `.cpkg` packages |
|---|---|---|
| Installed with | Hakchi2 CE (Mod Hub) | cpkg-installer |
| Address to add | `https://dna64.github.io/ModHubRepo` | `https://dna64.github.io/ModHubRepo/cpkg/` |
| Kept in | `packages/`, as the finished file | `cpkg/`, as the package's folder |
| Published on | the Mod Hub site | GitHub releases, listed on the same site |

Both follow the same rules for package IDs, namespaces and maintainers. A mod
can be here in both formats, under the same ID.

## Use this repository

### In Hakchi2 CE (.hmod and .clvg)

Modules → Mod Hub → Repositories → add:

    https://dna64.github.io/ModHubRepo

(If `siteUrl` in `repo.json` is set to a custom domain, use that instead.)

### In cpkg-installer (.cpkg)

    node dist\cpkg-installer.cjs source add modhub https://dna64.github.io/ModHubRepo/cpkg/

## Submit an .hmod or .clvg package

The easy way is [Mod Hub Studio](https://github.com/DNA64/ModHubStudio):
open the **Publish** tab, check that **Central repository** says
`DNA64/ModHubRepo` (the default), then click **Check** and **Open pull
request** next to the package. It forks this repository, adds
the package and opens the pull request for you.

By hand, add two files under `packages/` in a pull request:

```
packages/yourname.my-mod.hmod         the package, packed by Mod Hub Studio
packages/yourname.my-mod.hmod.json    { "version": "1.0.0", "maintainers": ["your-github-login"] }
```

## Submit a .cpkg package

A `.cpkg` (CommunityPKG) is an opkg package for classic consoles.
`.cpkg` packages are submitted as their folder, not as a built `.cpkg`. After the
merge, this repository builds the `.cpkg` and publishes it as a release.

1. Make the package folder with cpkg-installer (`convert` for an `.hmod`), build
   it, and test it on a console. The folder is `packages\<Package>`.
2. In a pull request, add the folder as `cpkg/<Package>/`, and next to it
   `cpkg/<Package>.json` with who maintains it:

```
cpkg/yourname.my-mod/CONTROL/control
cpkg/yourname.my-mod/CONTROL/...
cpkg/yourname.my-mod/usr/...
cpkg/yourname.my-mod.json       { "maintainers": [{ "login": "your-github-login" }] }
```

On GitHub's website: **Add file → Upload files**, then drag in a folder named
`cpkg` that holds the two. The website takes up to 100 files at a time and 25 MB
per file.

To update a package, raise `Version` in `CONTROL/control` and submit the changed
files. If you only repackaged someone else's release, add a revision instead:
`2.1.1-r1`.

### Releases

Each version becomes one release, tagged `<Package>_<Version>`, with the `.cpkg`
and a small `.json` that holds its index entry. **Don't edit or delete the files
of a release**: the index and people's installed copies depend on them. A
released version is never rebuilt. To change something, raise the version.
Removing a package's folder takes it out of the index; its releases stay.

## What the .cpkg checks enforce

- The folder builds, and its name is the `Package` in `CONTROL/control`: an ID
  like `yourname.my-mod`, under the same namespace rules as `.hmod` packages.
- New files mean a higher `Version`. Versions use letters, digits, dots and
  hyphens only, because they become part of a git tag.
- Only listed maintainers (or an admin) can update a package or ask to remove it.
- No files where a console would lose or clash with them: RAM disks, the menu's
  own files, saves, opkg's database.
- No links in the folder; list them in `CONTROL/symlinks`. `CONTROL/modes`
  (executables) and `CONTROL/dirs` (empty folders) keep what git and Windows
  drop. `convert` writes all three.

The report also lists what each package runs as root, for whoever reviews it.

## What the .hmod and .clvg checks enforce

- Only files in `packages/` and `cpkg/` may change (admins excepted).
- Each package is a plain tar.gz `.hmod` or `.clvg`, named the way Hakchi2 CE
  names it, with no errors from Mod Hub Studio's checks.
- Mods carry a `Version` in their readme, matching the `.json` file.
- An update must raise the version above the one already published.
- Only a package's listed maintainers (or an admin) can update or remove it;
  a new package must list the person submitting it.
- Packages are limited to `maxPackageMB` in `repo.json` (GitHub refuses files
  over 100 MB).

## Setting up a copy of this repository

1. Create the repository on GitHub from these files.
2. Edit `repo.json`: the title, description, admins, and `siteUrl` if you use
   a custom domain. Change the owners in `.github/CODEOWNERS` to match.
3. Merge or push once to `main` so **Publish site** creates the `gh-pages`
   branch, then set Settings → Pages to "Deploy from a branch", `gh-pages`,
   `/ (root)`.
4. In Settings → Branches, protect `main`: require a pull request, one
   approval, review from code owners, and the **check** status.

**Never merge a pull request from someone else that changes `.github/` or `ci/`** without
reading every line. A pull request is checked by its own copy of `check.yml`, so
one that edits it can make its own check pass.

`ci/cpkg-ci.cjs` is built from cpkg-installer's source (`src/ci.js`,
version 0.35.0). Replace the whole file to update it; don't edit it.

The `.hmod` and `.clvg` checks run code from `PUBLISHER_REPO` at `PUBLISHER_REF` (set at the top
of both workflows). Pin a tag there so a change to the publisher can't change
your rules unexpectedly.
