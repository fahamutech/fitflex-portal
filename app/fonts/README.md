# Plus Jakarta Sans

The portal's typeface, bundled so the build never fetches fonts over the network.

- Source: the FitFlex Design System's font files (weights 400 to 800).
- Format: WOFF2, subset to Latin and Latin Extended (Basic Latin, Latin-1, Latin Extended-A/B, general
  punctuation, currency signs). English and Kiswahili are fully covered.
- Loaded in `app/layout.tsx` with `next/font/local` as `--font-jakarta`.

Copyright 2020 The Plus Jakarta Sans Project Authors (https://github.com/tokotype/PlusJakartaSans).
Licensed under the SIL Open Font License, Version 1.1: https://openfontlicense.org
The copyright and licence notices are also carried inside each font file.

To add a script or glyphs, re-subset from the design system's TTF files with fontTools:

    pyftsubset PlusJakartaSans-400.ttf --flavor=woff2 --layout-features='*' --name-IDs='*' --unicodes=...
