# Accessibility

TeleDrive should be usable with a keyboard, a screen reader, and the text size and colors you choose. This page says what the app does today. It is not a formal audit, and it is not a conformance certificate.

Maintained by **Syotyojit Dev Nath Ovi**.

## What you can change

- **Text size.** Settings → Customize has Small, Default, Large, and Extra large. The sample line on that page updates as you move the control. Folder cards and file thumbnails have their own sizes.
- **Colors.** Light and dark themes can follow the system. Primary, background, and text colors can be set separately for light and dark, and each one can be reset.
- **Language.** English and বাংলা. The document language updates when you switch, so a screen reader follows the language of the interface.
- **Motion.** Where the system asks for reduced motion, TeleDrive cuts back transition and modal animation.

## Keyboard

The drive can be used without a pointer.

| Action | Keys |
|---|---|
| Focus search | `/` or Ctrl/Cmd+F |
| Shortcut list | `?` |
| Select all | Ctrl/Cmd+A |
| Rename | F2 |
| Download | Ctrl/Cmd+D |
| Move to Trash | Delete or Backspace |
| Clear the selection | Esc |
| Scroll to the top | `g` then `g` |
| Scroll to the bottom | `g` then `l` |
| Lock the app | Cmd+L on macOS, Ctrl+L on Windows and Linux |
| Close a preview | Esc |

Buttons, fields, and dialogs use native controls. Icon-only actions have a name for assistive technology. Status text that changes, such as a storage refresh, is marked so a screen reader can announce it.

## Reading and seeing

- Light and dark surfaces are chosen for contrast. If a default color is hard to read, Customize can change the text and the background without a new build.
- Images in the interface have a text alternative. Decorative marks are hidden from assistive technology.
- Previews do not depend on color alone. File type is also shown with a name and an icon label.
- The lock screen keeps the passcode action easy to reach. The developer line under it does not take taps.

## Screen readers

TeleDrive is used with VoiceOver, TalkBack, NVDA, and JAWS in mind: names on controls, state on switches, and the language of the page. Not every custom view has been checked with every reader on every platform. If a control is silent or mislabeled, that is a bug.

## Limits

- Folder Sync and large uploads still need the app open or a background check. Those system dialogs are the phone or desktop's own screens, not TeleDrive's.
- Some previews, including PDF and video, use their own controls. Those controls follow the viewer, and a system viewer is available for PDFs.
- Encrypted files need the passphrase you set. Accessibility does not provide a way around a lost passphrase.
- This statement describes the current interface. It does not claim WCAG certification.

## Tell us what blocks you

If a control has no name, a key does nothing, or text cannot be made large enough, say what you were trying to do and which device you were on.

**Syotyojit Dev Nath Ovi**  
GitHub: [syotyojitdevnath-droid/Tele-Drive](https://github.com/syotyojitdevnath-droid/Tele-Drive)
