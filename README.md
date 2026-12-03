

https://github.com/user-attachments/assets/4298f30f-1add-4913-a9de-7f6a09accf32







# Property Lookup

A Chrome extension for calling agents. Give it an address and it shows what Zillow and Redfin say about the home, side by side. On ReadyMode it reads the lead for you, checks the asking price against the camp's rules and opens the lead form already filled in.

[![Watch the demo](img/demo-thumb.jpg)](https://github.com/MOHAMEDVOS/Property-Lookup/raw/main/brag.mp4)

*Click the picture to watch the 30-second demo (recorded on an earlier version).*

## What's new in 0.2

- **Asking price check:** type the price and the panel turns green, amber or red for that camp.
- **Camp guide card:** the camp's row from the guide sheet, shown under the prices.
- **Fill lead form:** one click opens the lead form with the lead's details filled in.
- **One RES-ID, one PC:** an ID can only be in use on one Chrome profile at a time, and the admin can free it from the sheet.
- **Auto lookup switch:** turn off automatic searching on new leads.
- **Cable / Wi-Fi log:** each agent's connection type is recorded in the admin sheet (Windows).
- **0.2.1:** leads with no "Origin file" on ReadyMode now get their camp from the lead's own campaign tag.

## Install

1. Download or clone this folder.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `Property Lookup` folder.
5. On Windows, double-click `install.bat` once. It adds the small helper that tells cable from Wi-Fi. No admin rights needed.
6. Pin the extension from the puzzle-piece menu.

**Updating:** replace the files, click the reload icon on the extension, then refresh ReadyMode.

## Use

1. Click the Property Lookup icon. A side panel opens.
2. Enter your **RES-ID** and click **Log in**. This is needed once a week.
3. Open a lead on ReadyMode and the panel searches on its own. Anywhere else, type an address like `123 Main St, Austin, TX 78701` and click **Look up**.
4. Read the table: estimate, bed/bath, listed, type, zoning, square feet, link and address for both sites. The higher estimate is green and the lower one red. Click a value to copy it, or use **Copy all**.
5. Type the **asking price** (`190000` or `190k`) to check it against the camp's rules.
6. Click **Fill lead form**, check the form and submit it yourself.

### Asking price colours

| Colour | Meaning |
|---|---|
| Green | Within every price limit, with nothing left to check by hand. Motivation, timeline, area and notes are still yours to check. |
| Amber | It depends on a condition, or something is missing or unclear. Read the message. |
| Red | Over the limit, or another camp rule is broken. |

## If something shows up

| Message | What to do |
|---|---|
| Check needed | Finish the site's human check in the window that opened, then **Look up** again. |
| No match | The site has no exact match. Open the link and look yourself. |
| No camp for this lead | The extension could not tell the lead's campaign. Prices and the form still work. |
| No camp guide row for this camp | The camp guide sheet has no row with that name. |
| Rule changed in camp guide, check manually | The guide's wording changed. The admin updates the price rule. |
| This RES-ID is already logged in on another profile or PC | Close it there, or ask the admin to free the ID. |
| RES-ID not allowed / Could not reach the server | Check the ID with your admin, or check your internet. |

## Admin setup

The login, camp rules and connection log run on a Google Sheet. This public copy has placeholders (`YOUR_...`) instead of real addresses, so it will not log in until you fill them in.

1. Paste `apps-script.gs` into the sheet's Apps Script editor and deploy it as a web app.
2. Put the web app address in `config.js`, the camp guide sheet's ID in `apps-script.gs` and the lead form's address and question IDs in `leadform.js`.
3. The sheet needs an `agent allocation` tab (RES-ID, agent name) and a `price rules` tab. The camp guide sheet needs a `camp guide` tab and is only read, never written.
4. Run `checkAllCamps` in the editor to list camps or price rules that need fixing.
5. To free a RES-ID, select its row and use **Property Lookup > Free the selected RES-ID**.

## How it works

The extension opens Zillow and Redfin in a minimized window, reads the listing data and closes it. Your login, a random ID for this Chrome profile and the latest result are stored in your browser. The login sheet keeps which profile holds each RES-ID and the connection type.

| File | What it does |
|---|---|
| `manifest.json` | Extension settings and permissions |
| `sidepanel.html` / `sidepanel.js` | The panel |
| `background.js` | Runs the lookups and the connection check |
| `extract.js` / `sites.js` | Reads the listing pages |
| `readymode.js` | Reads address, owner, phone and campaign from a ReadyMode lead |
| `camprules.js` / `campview.js` / `campstore.js` | Price check, camp guide card and caching |
| `leadform.js` / `format.js` | Lead form link and shared formatting |
| `config.js` | Login |
| `apps-script.gs` | The Google Sheet side |
| `install.bat` | Windows connection helper |

## Tests

With Node.js installed:

```bash
node --test tests/*.test.js
```

Built by Mohamed Abdo.
