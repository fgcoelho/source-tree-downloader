# Source Tree Downloader

Extension that adds a `Sources DL` panel inside Chrome DevTools.

## What it does

- Reads resources exposed by `chrome.devtools.inspectedWindow.getResources()`.
- Enriches the list by parsing JavaScript and CSS source maps to surface entries like `webpack://...` when Chrome does not expose them directly.
- Preserves virtual paths such as `webpack://descomplica/...` under `virtual/webpack/...`.
- Lets you filter by detected file type such as `.ts`, `.tsx`, `.json`, or `.vue` before downloading.
- Shows loaded resources in a tree or a row view, with search, so you can inspect and select files either way.
- Downloads the currently checked selection as a single ZIP.

## Load it

1. Open `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select `/home/fgcoelho/app/newt/extension`.
5. Open DevTools on the target page and use the `Sources DL` panel.

## Notes

- This only downloads resources DevTools can see for the inspected page.
- `webpack://` and similar virtual entries still depend on source maps being available and, for best results, having `sourcesContent` inside the `.map` files.
- ZIP creation uses a queued in-browser packer so large selections do not trigger thousands of individual downloads.
- Some resources may fail if Chrome does not expose their content through the DevTools API.
