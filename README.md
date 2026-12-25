# Instagram Following Insights for Brave and Chrome

[![Extension checks](https://github.com/xaronnn/instagram-following-insights/actions/workflows/checks.yml/badge.svg)](https://github.com/xaronnn/instagram-following-insights/actions/workflows/checks.yml)
[![Download](https://img.shields.io/github/v/release/xaronnn/instagram-following-insights?label=Download)](https://github.com/xaronnn/instagram-following-insights/releases/latest)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-4935dc)

See who doesn't follow you back on Instagram. This Chromium browser extension adds a label to your own **Following** list and moves those accounts to the top. Your profile links, avatars, search field and Instagram's Following buttons stay in place.

![Illustration of the Instagram Following list with non-followers first, verified profiles and individual refresh buttons](docs/preview.png)

*Illustration using fictional accounts. The exact layout depends on Instagram.*

## Install the extension

1. [Download Following Insights](https://github.com/xaronnn/instagram-following-insights/releases/latest/download/following-insights.zip) and extract the ZIP into a permanent folder.
2. Open `brave://extensions` in Brave or `chrome://extensions` in Chrome.
3. Enable **Developer mode**, click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Reload any open Instagram tabs. Sign in on [Instagram](https://www.instagram.com/), open your own profile and click **Following**.

No build step or separate sign-in is required. To update, replace the files in the same folder, reload the extension and refresh Instagram. You can also [download the source](https://github.com/xaronnn/instagram-following-insights/archive/refs/heads/main.zip).

## Check a profile

Open your own Following list once to build the local cache. Then visit a profile you follow. **Doesn't follow you** appears beside the three-dot menu when the cached comparison confirms it. Visiting a profile does not trigger an extra comparison request.

Use the circular arrow to check that account again. This reads your follower list, which can take multiple requests, and updates the stored result. A newly followed account may show only the arrow until checked. If the extension cannot identify your account or the profile controls, it leaves the header unchanged.

## Reading your list

| What you see | What it means |
| --- | --- |
| **Doesn't follow you** | The account was absent from your followers at the last comparison. Unverified accounts appear first, then verified accounts, then mutual follows. |
| **156 of 201 shown by Instagram** | Instagram has rendered 156 rows out of the 201 accounts on your profile. The remaining rows may still load. This is not a count of non-followers. |
| **Checked 5m ago** | The last full comparison finished five minutes ago. Hover for the date and time. |
| **↻** | Recheck one profile. The full comparison timestamp stays unchanged. |
| **Refresh all** | Request a new comparison and invalidate the native list cache for the next open. |

Search uses Instagram's own results. The extension never automatically follows or unfollows anyone. Verify a profile before acting on an old result.

## Caching and privacy

The first comparison reads your following and follower lists through Instagram's web endpoints. The extension stores account IDs, usernames, verification flags and comparison results in local extension storage. They persist across restarts. Use **Refresh all** to update them. Removing the extension clears its local storage.

A separate page script handles Instagram's own Following requests on your profile. For lists of up to 500 accounts it requests date ordering and can reuse a complete response in the same tab for 15 minutes. Reloading the page clears that temporary cache. Expiry does not start a background job. Instagram can still request avatars and relationship updates.

The extension uses the `storage` permission and runs only on instagram.com and www.instagram.com. It has no analytics or external backend. It does not ask for your password or export cookies.

## Compatibility and troubleshooting

- Designed for desktop Instagram in Brave and Chrome. The extension labels are in English. It detects the Following link by its position in the profile statistics and handles several numeral systems. Instagram experiments and abbreviated counts may prevent detection.
- Missing rows? Clear the search field. Automatic pagination is bounded. Instagram may stop returning accounts, and the extension cannot display native rows that Instagram has not supplied.
- A comparison stops after 15 pages per list or if the counts do not match. The previous successful snapshot stays available. Some large accounts may not be supported.
- Manual checks have a one-minute cooldown. Full checks are limited to one per 30 minutes. Failed comparison requests pause checks for an hour. These limits do not guarantee protection from Instagram restrictions. Stop if Instagram displays a warning.
- This independent extension relies on undocumented Instagram web behavior. It is not affiliated with Instagram or Meta.

## Development

Run `node --test tests/extension.test.cjs` with Node.js 22 or newer. See [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).
