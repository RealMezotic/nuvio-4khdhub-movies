
"use strict";

/*
 * Nuvio 4KHDHub Movies
 * Movie-only provider.
 */

var cheerioModule = require("cheerio-without-node-native");
var cheerio = cheerioModule.default || cheerioModule;

var PROVIDER_NAME = "CVN-4KHDHub";
var URLS_JSON = "https://raw.githubusercontent.com/Zenda-Cross/vega-providers/refs/heads/main/urls.json";
var TMDB_API_KEY = "1865f43a0549ca50d341dd9ab8b29f49";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
var fallbackBase = "https://4khdhub.one";
var cachedBase = "";
var cachedAt = 0;

function requestText(url, extraHeaders) {
  return fetch(url, {
    headers: Object.assign({ "User-Agent": UA }, extraHeaders || {}),
    redirect: "follow"
  }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  });
}

function getBaseUrl() {
  if (cachedBase && Date.now() - cachedAt < 3600000) {
    return Promise.resolve(cachedBase);
  }

  return requestText(URLS_JSON).then(function (body) {
    var data = JSON.parse(body);
    var url = data && data["4khdhub"] && data["4khdhub"].url;
    cachedBase = (url || fallbackBase).replace(/\/+$/, "");
    cachedAt = Date.now();
    return cachedBase;
  }).catch(function () {
    return cachedBase || fallbackBase;
  });
}

function getMovieDetails(tmdbId) {
  var url = "https://api.themoviedb.org/3/movie/" +
    encodeURIComponent(tmdbId) + "?api_key=" + TMDB_API_KEY;

  return fetch(url).then(function (res) {
    if (!res.ok) throw new Error("TMDB lookup failed");
    return res.json();
  }).then(function (data) {
    return {
      title: data.title || data.original_title || "",
      year: data.release_date ?
        parseInt(data.release_date.slice(0, 4), 10) : 0
    };
  });
}

function normalizeTitle(s) {
  return String(s || "").toLowerCase()
    .replace(/\[[^\]]*]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().replace(/\s+/g, " ");
}

function levenshtein(a, b) {
  var row = [];
  for (var i = 0; i <= b.length; i++) row[i] = i;

  for (var i2 = 1; i2 <= a.length; i2++) {
    var prev = row[0];
    row[0] = i2;

    for (var j = 1; j <= b.length; j++) {
      var temp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        prev + (a.charAt(i2 - 1) === b.charAt(j - 1) ? 0 : 1)
      );
      prev = temp;
    }
  }
  return row[b.length];
}

function findMoviePage(base, title, year) {
  var searchUrl = base + "/?s=" +
    encodeURIComponent(title + (year ? " " + year : ""));

  return requestText(searchUrl).then(function (html) {
    var $ = cheerio.load(html);
    var cards = $(".card-grid").children().toArray();

    if (!cards.length) cards = $(".movie-card").toArray();

    var target = normalizeTitle(title);

    var candidates = cards.map(function (el) {
      var card = $(el);
      var cardTitle =
        card.find(".movie-card-title").text().trim() ||
        card.find("h2,h3").first().text().trim() ||
        card.text().trim();

      var href = card.attr("href") ||
        card.find("a").first().attr("href");

      var meta = card.find(".movie-card-meta").text() || card.text();
      var match = String(meta).match(/\b(19|20)\d{2}\b/);
      var cardYear = match ? parseInt(match[0], 10) : 0;

      var distance = levenshtein(target, normalizeTitle(cardTitle));
      var score = distance +
        (year && cardYear ? Math.abs(year - cardYear) * 2 : 0);

      return { href: href, score: score };
    }).filter(function (x) {
      return x.href;
    });

    candidates.sort(function (a, b) {
      return a.score - b.score;
    });

    if (!candidates.length) return null;

    var best = candidates[0];
    if (best.score > Math.max(5, Math.floor(target.length * 0.35))) {
      return null;
    }

    return new URL(best.href, base + "/").href;
  });
}

function extractHubCloudPage(hubUrl) {
  return requestText(hubUrl, { Referer: hubUrl }).then(function (html) {
    var $ = cheerio.load(html);
    var next = "";

    var match = html.match(
      /(?:var|let|const)\s+url\s*=\s*['"]([^'"]+)['"]/i
    );

    if (match) next = match[1];

    if (!next) {
      next = $(".fa-file-download").parent().attr("href") || "";
    }

    if (!next) return [];

    return requestText(new URL(next, hubUrl).href, {
      Referer: hubUrl
    }).then(function (nextHtml) {
      var $$ = cheerio.load(nextHtml);
      var streams = [];

      $$("a").each(function (_, el) {
        var a = $$(el);
        var href = a.attr("href") || "";
        var label = (a.text() || "").trim();

        if (!href || href.charAt(0) === "#") return;

        if (/pixeldrain\.com\/u\//i.test(href)) {
          href = href.replace("/u/", "/api/file/");
        }

        var server = "";

        if (/pixeldrain/i.test(href)) server = "PixelDrain";
        else if (/fastdl|fsl\./i.test(href)) server = "FastDL";
        else if (/hubcdn/i.test(href)) server = "HubCDN";
        else if (/gofile\.io/i.test(href)) server = "Gofile";
        else if (/\.(mkv|mp4|m3u8)(\?|$)/i.test(href)) {
          server = "Direct";
        }

        if (server && !streams.some(function (s) {
          return s.url === href;
        })) {
          streams.push({
            url: href,
            server: server,
            label: label
          });
        }
      });

      return streams;
    });
  }).catch(function (err) {
    console.log("[4KHDHub] Extraction failed:", err.message);
    return [];
  });
}

function extractStreamsFromMoviePage(movieUrl) {
  return requestText(movieUrl).then(function (html) {
    var $ = cheerio.load(html);
    var entries = [];

    $(".download-item").each(function (_, el) {
      var item = $(el);
      var title = item.text().replace(/\s+/g, " ").trim();

      var hub = item.find("a").filter(function (_, a) {
        var href = $(a).attr("href") || "";
        var txt = $(a).text() || "";
        return /hubcloud/i.test(href) || /hubcloud/i.test(txt);
      }).attr("href");

      if (hub) {
        entries.push({
          title: title || "Movie",
          url: new URL(hub, movieUrl).href
        });
      }
    });

    return Promise.all(entries.map(function (entry) {
      return extractHubCloudPage(entry.url).then(function (items) {
        return items.map(function (item) {
          var text = (entry.title + " " + item.label).toLowerCase();

          var quality = /\b(2160p|4k)\b/.test(text) ? "4K" :
            /\b1080p\b/.test(text) ? "1080p" :
            /\b720p\b/.test(text) ? "720p" : "Unknown";

          return {
            name: PROVIDER_NAME,
            title: entry.title + " • " + quality + " • " + item.server,
            url: item.url,
            quality: quality,
            headers: {
              "User-Agent": UA,
              "Referer": "https://4khdhub.one/"
            }
          };
        });
      });
    })).then(function (results) {
      return results.reduce(function (all, one) {
        return all.concat(one);
      }, []);
    });
  });
}

function getStreams(tmdbId, mediaType) {
  if (String(mediaType || "movie").toLowerCase() !== "movie") {
    return Promise.resolve([]);
  }

  return getMovieDetails(tmdbId).then(function (movie) {
    if (!movie.title) return [];

    return getBaseUrl().then(function (base) {
      return findMoviePage(base, movie.title, movie.year)
        .then(function (movieUrl) {
          if (!movieUrl) return [];
          return extractStreamsFromMoviePage(movieUrl);
        });
    });
  }).catch(function (err) {
    console.log("[4KHDHub] Provider error:", err.message);
    return [];
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    getStreams: getStreams
  };
}
