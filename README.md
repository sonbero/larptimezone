# LarpTimezone

A [Vencord](https://vencord.dev) privacy userplugin for keeping your real timezone out of Discord screenshots. Choose a display timezone, optionally change relative day labels, and hide timezone names.

## Settings

| Setting | What it does |
| --- | --- |
| **Timezone** | Zone every timestamp is shown in. Pick one, or choose **Custom…** and enter any IANA name (`Asia/Tokyo`, `America/New_York`, …). Leave on **System** for your real zone. |
| **Days ahead** | Moves the reference clock back so today's messages read as **Tomorrow** with +1 day. |
| **Hide timezone name** | Drops timezone names and `GMT+9`-style offsets from formatted dates. |

## Install

Custom plugins need a Vencord build from source. See the [official guide](https://docs.vencord.dev/installing/custom-plugins/).

```sh
git clone https://github.com/Vendicated/Vencord
cd Vencord
pnpm install --frozen-lockfile
mkdir -p src/userplugins
cp -r /path/to/larptimezone src/userplugins/larptimezone
pnpm build
pnpm inject
```

Restart Discord, then enable **LarpTimezone** in **Settings → Vencord → Plugins**.

## Notes

Display only: messages keep their real timestamps, and other people see their own timezone. Already-rendered messages may need a scroll or channel switch before they repaint.

Licensed under GPL-3.0-or-later, same as Vencord.
