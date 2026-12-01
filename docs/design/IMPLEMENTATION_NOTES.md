# SwiftDrop customer portal: implementation notes

Agreed differences between `swiftdrop-customer-portal.html` and the app. Each one is deliberate.

## Choice chips and payment cards (Send parcel)
The design hides the radio and checkbox inputs inside `.chipset` and `.pay` with `display:none`. That takes them out of the keyboard order and away from screen readers.

The app keeps real inputs and hides them only visually: 1×1 px, transparent, positioned absolutely. As a result:
- arrow keys move between radio options and Space toggles a checkbox;
- a keyboard-focused chip or card shows the accent focus ring;
- the look is unchanged, and the parity checks still pass.

## Form validation timing (Send parcel)
Empty required fields are reported when the customer presses Continue (or Confirm), as in the design. Leaving a field reports only invalid values that were typed into it. Showing an error as an empty field loses focus would shift the buttons while a click is on its way.

## Pickup contact name (Send parcel)
"Contact name" is required, at most 100 characters, and pre-filled from the account. It is sent as the booking's `sender.name`.

## No insurance wording
The backend has no insurance. The design and the app therefore say:
- in the fee summary: "Declared value is noted on your booking";
- under Declared value: "Noted on your booking for reference."

The declared value is stored only in the booking notes.
