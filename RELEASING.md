# Releasing

Bazoš Rider is signed by Mozilla but not listed on addons.mozilla.org
("on your own" distribution). Installed copies update themselves: Firefox
reads `updates.json` from this repository (the manifest's `update_url`) and
downloads the signed `.xpi` from the GitHub release it points to.

For each version:

1. Raise `version` in `package.json`, add it to `CHANGELOG.md`, run
   `npm run build` and `npm run verify`, commit.
2. Zip the contents of `Firefox/` (the files, not the folder) and upload it at
   <https://addons.mozilla.org/developers/addon/bazos-rider/versions/submit/>
   as "On your own". A version number can be signed only once.
3. Download the signed `.xpi` from the Developer Hub and attach it to a GitHub
   release named `v<version>`, as `bazos-rider-<version>.xpi`.
4. Add the version to `updates.json` (newest last) and push. Firefox checks
   about once a day; *about:addons → ⚙ → Check for Updates* checks now.

Only list a version in `updates.json` once its `.xpi` is on the release:
Firefox would otherwise try a missing file.
