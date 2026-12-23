# Headline fonts

| File | Source | Used for |
| --- | --- | --- |
| `goldbach-display.woff2` | [Zhuque Fangsong v0.212](https://github.com/TrionesType/zhuque/releases/tag/v0.212) | Home headlines |
| `goldbach-titles.woff2` | [Noto Serif SC 2.02](https://fonts.google.com/noto/specimen/Noto+Serif+SC), variable | Main-site titles |
| `goldbach-topics.woff2` | same | Characters added by conjecture names |
| `goldbach-reserve.woff2` | same | Other characters used in the interface text |

Letters and digits in titles use the KaTeX fonts from `node_modules`. The licences are published at
`/font-licenses.txt`.

Each `.txt` file lists the characters kept in the font of the same name. When a headline or title needs
a new character, add it there, rebuild, and copy the printed `unicode-range` (neighbouring codes may be merged) into `src/css/fonts.css`:

```
node src/fonts/subset.mjs ZhuqueFangsong-Regular.ttf NotoSerifSC-VF.ttf
```

`tests/fonts.test.mjs` fails if a home headline or page name has a character these files lack.
