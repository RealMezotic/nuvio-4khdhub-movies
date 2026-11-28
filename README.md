# Nuvio 4KHDHub Movies

Movie-only Nuvio provider port based on the Zenda-Cross Vega `4khdhub` provider.

## Files
- `manifest.json`
- `providers/4khdhub-movies.js`

## Install
1. Host this folder in a public GitHub repository.
2. In Nuvio, open Settings → Plugins and add the raw URL to `manifest.json`.
3. Refresh providers and enable **CVN-4KHDHub Movies**.

## Important
- The manifest uses Nuvio's object format (`{ "name", "version", "scrapers": [...] }`), not Vega's array manifest.
- Only `movie` is declared as a supported type; TV/series requests return no streams.
- Nuvio provider interface follows `module.exports = { getStreams(tmdbId, mediaType) }`.
- The source website and its mirror domains can change, and anti-bot protections can prevent requests. This package has been syntax-checked, but a live playback test inside your Nuvio build is still required.
- The TMDB key is copied from a publicly visible community provider implementation; replace it with your own TMDB API key if it becomes rate-limited.
- This is a community conversion, not an official Zenda-Cross or Nuvio release.
