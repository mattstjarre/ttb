# Real-photo label samples

Drop the phone photos here with **these exact names** (referenced by
`scripts/samples-data.mjs`). JPG or PNG (not HEIC — it won't render in a browser):

- `aviana.jpg`   — Aviana Cabernet (wine, France)
- `kaiyo.jpg`    — Kaiyō Whisky (spirits, Japan)
- `diamore.jpg`  — di Amore Amaretto (spirits, US)
- `talma.jpg`    — Talma Garnacha (wine, Spain)
- `espolon.jpg`  — Espolòn Tequila Blanco (spirits, Mexico)

Then:

```bash
npm run gen:samples    # adds the present ones to the app's sample picker
npm run test:real      # runs them through the pipeline (qualitative)
npm run deploy:frontend
```

`gen:samples` includes only the files that are actually present, so partial sets are fine.
