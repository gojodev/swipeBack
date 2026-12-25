![SwipeBack: two-finger swipes to go back and forward, for Opera GX](images/banner.png)

# SwipeBack

Swipe with two fingers on your touchpad to go back or forward. Made for Opera GX.

![Swiping right goes back to the previous page, swiping left goes forward again](images/swipe.gif)

- Swipe right to go **back**, swipe left to go **forward**.
- An arrow follows your fingers. Let go before its ring is full and nothing happens.
- When there is no page to go to, the arrow stays dim.
- Alt + ← or → and the back and forward buttons on a mouse show the same arrow.

## Reading sideways won't lose your page

Scrolling a long line of code back to its start often ends with a little too much swipe. SwipeBack notices that you were scrolling and keeps you on the page.

![Scrolling a long line of code past its start stays on the page; swiping outside the box goes back](images/reading.gif)

It also leaves you where you are when you:

- scroll wide tables, text fields, carousels or right-to-left text
- move around a map, a canvas or an editor that uses the touchpad itself
- scroll diagonally, zoom, select text, or hold Ctrl, Shift, Alt or the Windows/Command key
- watch something in full screen

Once a box has nothing left to scroll, stop for about a second and swipe again to go back.

## Install

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/swipeback/kajimfcbamhmbgkdfpbedcianbeobnck), or load it yourself:

1. Download this repository.
2. Open `opera://extensions` and switch on **Developer mode**.
3. Choose **Load unpacked** and pick the folder.

To use it on Google, Bing and other search engines, open SwipeBack's details in `opera://extensions` and switch on **Allow access to search page results**. Opera keeps every extension off those pages until you do.

## Settings

Click the SwipeBack icon in the toolbar.

![The popup in dark and light themes, and switched off for one site](images/popup.png)

- **On or off for this site**
- **Swipe distance**: short, normal or long. Longer is harder to trigger by accident.
- **Show the arrow while swiping**, and for the keys and mouse buttons

You can also give back and forward their own keyboard shortcuts in `opera://extensions/shortcuts`.

## Where it can't work

Browsers keep extensions off their own pages, such as Opera's Speed Dial, settings and the PDF viewer, and off extension stores. You can swipe back to the Speed Dial, but not away from it. Alt + ← and → still work there, without the arrow. The buttons on a mouse don't.

## Permissions

| Permission | Why |
| --- | --- |
| Read and change data on all sites | To notice swipes, Alt + arrows and mouse buttons, and draw the arrow on any page |
| `storage` | To remember your settings |
| `scripting` | To start in tabs that were already open when you installed or updated it |

SwipeBack collects nothing and sends nothing anywhere.

## Development

There is nothing to build and nothing to install. The tests need [Node.js](https://nodejs.org) 22 or newer and Opera GX:

```sh
node --test "test/*.test.mjs"
```

They open a separate, temporary copy of Opera GX, so your own tabs are never touched. On Windows it stays invisible. If Opera GX is installed somewhere unusual, set `OPERA_GX` to the path of its program file.

Tests can't feel like a real touchpad, so there is a hands-on playground too: open [`test/playground/page1.html`](test/playground/page1.html) in Opera GX.

```
├─ manifest.json
├─ background.js        updates open tabs, handles shortcuts, passes on swipes from embedded frames
├─ content.js           runs in every page: swipes in, back or forward out, and the arrow for keys and mouse buttons
├─ lib/
│  ├─ gesture.js        decides what counts as a swipe
│  ├─ scrolling.js      decides whether the page needs the movement itself
│  ├─ indicator.js      the arrow
│  └─ settings.js       defaults shared by the page and the popup
├─ popup.html, popup.js, popup_style.css
├─ fonts/, icons/, images/
└─ test/                automatic tests, and playground/ to try by hand
```

## Credits

Made by [Emmanuel Koledoye](https://gojodev.com). The fonts, [Space Grotesk](fonts/OFL-SpaceGrotesk.txt) and [JetBrains Mono](fonts/OFL-JetBrainsMono.txt), are under the SIL Open Font License.
