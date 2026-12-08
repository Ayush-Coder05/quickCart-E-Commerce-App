# QuickCart third-party licences

Reviewed 8 December 2026. Frontend versions come from `frontend/package-lock.json`. Python versions come from the installed distributions in the audit environment. `backend/requirements.txt` specifies minimum versions, so a fresh deployment can resolve a different set.

## Frontend direct dependencies

| Package | Locked version | Licence |
| --- | --- | --- |
| `expo` | 58.1.1 | MIT |
| `expo-router` | 58.0.34 | MIT |
| `expo-build-properties`, `expo-constants`, `expo-font` | 58.0.12, 58.0.16, 58.0.12 | MIT |
| `expo-image`, `expo-image-picker`, `expo-linear-gradient` | 58.0.19, 58.0.10, 58.0.4 | MIT |
| `expo-linking`, `expo-location`, `expo-notifications` | 58.0.17, 58.0.24, 58.1.11 | MIT |
| `expo-splash-screen`, `expo-status-bar`, `expo-system-ui`, `expo-web-browser` | 58.0.15, 58.0.5, 58.0.7, 58.1.0 | MIT |
| `@expo/vector-icons` | 15.1.1 | MIT |
| `@react-native-async-storage/async-storage` | 2.2.0 | MIT |
| `@react-navigation/native` | 7.5.1 | MIT |
| `react`, `react-dom`, `react-native`, `react-native-web` | 19.3.0, 19.3.0, 0.88.1, 0.21.4 | MIT |
| `react-native-gesture-handler`, `react-native-reanimated` | 3.3.0, 4.7.1 | MIT |
| `react-native-safe-area-context`, `react-native-screens`, `react-native-worklets` | 5.11.1, 4.30.1, 0.13.0 | MIT |
| `@types/react`, `eslint`, `eslint-config-expo` | 19.3.0, 9.39.4, 58.0.4 | MIT |
| `typescript` | 6.0.3 | Apache-2.0 |

The interface uses platform-provided text fonts. The application imports only the Ionicons family from Expo's icon package. Ionicons is MIT-licensed. Expo's package and its vendored icon wrapper carry separate MIT notices. The browser and native artifacts may also include assets from Expo Router and React Navigation. [Ionicons licence](https://github.com/ionic-team/ionicons/blob/main/LICENSE) · [Expo Vector Icons licence](https://github.com/expo/vector-icons/blob/master/LICENSE)

The lockfile contains 870 packages across runtime, tooling and optional platform packages. Licence declarations include MIT, Apache-2.0, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, Python-2.0, The Unlicense and alternatives involving CC0-1.0. Review these entries when assembling the release notices:

| Package | Licence | Distribution consideration |
| --- | --- | --- |
| `lightningcss@1.33.0` and optional binaries | MPL-2.0 | CSS tooling. Preserve notices and provide the corresponding covered source when distributing its binaries. [Licence](https://github.com/parcel-bundler/lightningcss/blob/master/LICENSE) |
| `node-forge@1.4.4` | BSD-3-Clause OR GPL-2.0 | Apply the BSD-3-Clause option when redistributing. Retain the applicable notice. [Licence](https://github.com/digitalbazaar/forge/blob/main/LICENSE) |
| `caniuse-lite@1.0.30001823` | CC-BY-4.0 | Include attribution and the licence if redistributing the dataset. [Licence](https://github.com/browserslist/caniuse-lite/blob/main/LICENSE) |
| `argparse@2.0.1` | Python-2.0 | Keep its original licence text with any copy redistributed. [Licence](https://github.com/nodeca/argparse/blob/master/LICENSE) |

## Backend direct dependencies

| Package | Audited installed version | Licence |
| --- | --- | --- |
| FastAPI | 0.143.0 | MIT |
| Uvicorn | 0.54.0 | BSD-3-Clause |
| Motor | 3.7.1 | Apache-2.0 |
| PyMongo | 4.18.3 | Apache-2.0 |
| Pydantic | 2.14.1 | MIT |
| bcrypt | 5.0.0 | Apache-2.0 |
| PyJWT | 2.15.1 | MIT |
| python-dotenv | 1.2.4 | BSD-3-Clause |
| python-multipart | 0.0.32 | Apache-2.0 |

Checked installed Python transitive metadata for Starlette, AnyIO, Annotated Types, Click, dnspython, h11, idna, pydantic-core, typing-inspection and typing-extensions. The optional `uvicorn[standard]` dependencies vary by platform. Collect their licence files from the deployed environment. The repository's `docs/` utilities reference python-pptx and lxml for academic documents outside the production application runtime. MongoDB Community Server is separately licensed under SSPL. See the terms for the database distribution or managed service actually used. [MongoDB licensing FAQ](https://www.mongodb.com/legal/licensing/server-side-public-license/faq)

## Notices and release packaging

- Retain each package's original `LICENSE`, `NOTICE` and attribution files with redistributed copies. Package metadata and the table above summarize the terms. Build the notice bundle from the packages actually present in the release, including native Gradle, CocoaPods and Swift Package Manager dependencies where applicable.
- Include the applicable complete notices with native, web and server distributions. Review native package licences and any transitive asset emitted by a clean export. Records for third-party product images, logos and packaging need their own authorization and attribution, independent of the software licences.
- The basket-weave QuickCart mark, app artwork and in-app banners introduced in this audit were created for the project. The project retains platform fonts and licensed interface glyphs. The catalog fallback uses a generic category illustration.

### Expo Vector Icons, vendored wrapper, and Ionicons

The following MIT notice covers the attribution for the selected icon library and its wrapper. Preserve the corresponding upstream notice files with distribution.

```text
The MIT License (MIT)

Copyright (c) 2015 Joel Arvidsson
Copyright (c) 2020 650 Industries
Copyright (c) 2015-present Ionic (http://ionic.io/)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
