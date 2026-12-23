# Keyboard Shortcuts

Arbitra has keyboard shortcuts for frequent users and the support team. Press
`?` anywhere (outside a text field) to open the in-app help overlay listing
every shortcut and its current key combination. The keyboard button in the
user dashboard header opens the same overlay.

`Mod` means `Ctrl` on Windows/Linux and `⌘` on macOS.

## Default shortcuts

| Action                  | Default | What it does                                               |
| ----------------------- | ------- | ---------------------------------------------------------- |
| New agreement           | `Mod+N` | Opens `/user/escrow/new`                                   |
| Save current form       | `Mod+S` | Submits the form on screen (e.g. the escrow creation form) |
| Focus search            | `Mod+K` | Focuses the page's search box, else the header search      |
| Show keyboard shortcuts | `?`     | Toggles the help overlay (`Esc` closes it)                 |
| Go to dashboard         | `Alt+D` | `/user`                                                    |
| Go to agreements        | `Alt+A` | `/user/contracts`                                          |
| Go to transactions      | `Alt+T` | `/user/transactions`                                       |
| Go to disputes          | `Alt+I` | `/user/disputes`                                           |
| Go to settings          | `Alt+S` | `/settings`                                                |

While typing in an input, textarea or select, only `Mod` shortcuts fire, so
plain keys such as `?` still type normally.

Some browsers reserve a few combinations for themselves (Chrome does not let
pages override `Ctrl+N`). Rebind those in settings if they do not fire.

## Customising

Open **Settings → Shortcuts** (`/settings#shortcuts`). Click **Change** next
to an action and press the new combination (`Esc` cancels). A combination
already used by another action is rejected with a message naming that action.
Custom bindings are saved in the browser (`arbitra-shortcuts` in
`localStorage`) and can be reset one at a time or all at once.

## For developers

- Definitions, the key normaliser and the persisted store live in
  `lib/shortcuts.ts`; the global listener and help overlay are in
  `components/shortcuts/`, mounted once from `app/RootLayoutClient.tsx`.
- To make a form respond to the save shortcut, call
  `useSaveShortcut(handler)` from `lib/shortcuts.ts` in the form component.
- To make a search input the target of the search shortcut, add the
  `data-shortcut-search=""` attribute to it.
- To add a shortcut, add an entry to `SHORTCUT_DEFINITIONS` and a label under
  `shortcuts.actions` in every translation file in `lib/i18n/translations/`.
