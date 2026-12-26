# Third-Party Notices

TeleDrive includes and uses third-party software components. Their copyrights and license terms remain with their respective authors and copyright holders. Nothing in TeleDrive's project license removes or replaces the license obligations that apply to these components.

This file is a notice and inventory summary, not a substitute for the full license texts distributed with the relevant packages.

## 1. JavaScript and TypeScript dependencies

The complete dependency names, versions, and license identifiers recorded by npm are listed in [package-lock.json](./package-lock.json). That file is the authoritative version-specific dependency inventory for this checkout.

The current dependency metadata includes components under the following license identifiers or expressions:

- Apache-2.0
- Apache-2.0 OR MIT
- BSD-2-Clause
- BSD-3-Clause
- CC-BY-4.0
- ISC
- MIT
- MIT OR Apache-2.0
- MPL-2.0
- MPL-2.0 OR Apache-2.0
- OFL-1.1
- 0BSD
- Unlicense
- Zlib and combined license expressions

These identifiers describe individual dependencies, not a single license for TeleDrive. Consult each package's own license and notice files for the complete terms. Preserve required copyright, attribution, license, and source-availability notices when redistributing applicable components.

### Notable dependencies requiring attention

- `@cryptography/aes@0.1.1` is recorded as `GPL-3.0-or-later` in the current lockfile and is a dependency of `telegram`. Its GPL terms continue to apply to that component. Do not remove or change its license metadata unless the dependency is actually replaced or the copyright holder grants different licensing permission.
- `dompurify@3.4.18` is recorded as `MPL-2.0 OR Apache-2.0`. Follow the selected license's terms and retain the relevant notices.
- `lightningcss@1.33.0` and its platform packages are recorded as `MPL-2.0`. Retain the MPL notices and comply with its source-disclosure requirements for covered modifications.
- `@fontsource-variable/geist@5.3.0` is recorded as `OFL-1.1`. The font remains subject to the SIL Open Font License, Version 1.1.

The lockfile can change as dependencies are updated. Recheck this notice and the actual package license files whenever dependencies are added, removed, or upgraded.

## 2. PDF.js

TeleDrive includes the following PDF.js distribution files:

- `public/pdfjs/pdf.min.js`
- `public/pdfjs/pdf.worker.min.js`

The files contain the following notice:

Copyright 2023 Mozilla Foundation.

Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at:

https://www.apache.org/licenses/LICENSE-2.0

The original copyright and license notices are retained in the distributed files. If the bundled PDF.js version or files are changed, update this notice to match the exact upstream distribution and retain any applicable NOTICE file.

## 3. Android Gradle Wrapper

TeleDrive includes Gradle Wrapper scripts for Android builds:

- `src-tauri/gen/android/gradlew`
- `src-tauri/gen/android/gradlew.bat`

The scripts contain the following notice:

Copyright 2015 the original author or authors.

Licensed under the Apache License, Version 2.0. You may obtain a copy of the License at:

https://www.apache.org/licenses/LICENSE-2.0

The original notices are retained in the wrapper scripts.

## 4. Geist font

TeleDrive uses the Geist variable font through `@fontsource-variable/geist`. The package metadata records the font package as licensed under the SIL Open Font License, Version 1.1.

License text and information:

https://openfontlicense.org/

The font files and any redistributed copies remain subject to the OFL terms, including applicable reserved-font-name conditions.

## 5. License compliance

When distributing TeleDrive or a build containing third-party components:

1. Retain copyright, license, and attribution notices required by each component's license.
2. Include the applicable full license texts and any upstream NOTICE files where required.
3. For MPL-covered files, comply with the MPL requirements for modified covered files and make their source available as required.
4. For Apache-2.0 components, comply with the license's notice, attribution, and modification requirements.
5. For OFL-licensed fonts, comply with the font license's redistribution and reserved-font-name requirements.
6. Do not describe a third-party component as solely authored or owned by the TeleDrive project.
7. Recheck this file against the actual packages and files included in every release.

This document is a summary. The license text and notices supplied with each third-party component control where they apply.

## 6. TeleDrive project attribution

TeleDrive's original project creator and maintainer:

**Syotyojit Dev Nath Ovi**

Official repository:

https://github.com/syotyojitdevnath-droid/Tele-Drive

Third-party components remain the property of their respective copyright holders.
