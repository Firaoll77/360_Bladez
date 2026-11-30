# Concentric Nested Border-Radius System

This document outlines the nested border-radius system used across 360_Bladez. It ensures that all nested visual elements (cards, inputs, buttons, badges, modals, and thumbnails) maintain concentric corner curves that feel harmonious to the eye, preventing awkward corner collisions and square edges.

---

## 1. The Core Rule (Concentric Corners)

When a rounded element is placed inside a rounded container, concentric curvature requires the inner curve radius to match the center of the outer curve:

$$\text{Inner Radius} = \text{Outer Radius} - \text{Distance Between Edges}$$

Where:
$$\text{Distance} = \text{Padding} + \text{Parent Border Width}$$

If the inner radius is equal to the outer radius, the inner corner looks too blunt and bunches into the outer container. If it is subtracted proportionally, the gap between the two curves remains constant around the turn.

---

## 2. The Exception Rule for Large Gaps & 10px Grid

Linear subtraction breaks down when the gap between the child and parent is large. As distance $d \to R_{\text{outer}}$, linear subtraction $R_{\text{outer}} - d \to 0$, producing sharp, almost-square corners (e.g. 2px or 0px) inside softly rounded cards.

### Clamping Rules:
1. **Moderate Large Gap ($d > \approx \frac{1}{2} R_{\text{outer}}$)**:
   Clamp the inner radius to a floor of approximately half the outer radius:
   $$R_{\text{floor}} \approx \max(6\text{px}\dots8\text{px}, \frac{1}{2} R_{\text{outer}})$$
2. **Disconnected Gap ($d \ge R_{\text{outer}}$)**:
   When the child is far from the container edges, the concentric relationship visually uncouples. Assign the child its own independent radius (8–12px).
3. **10px Spacing Grid Rule**:
   Where the site's 10px spacing grid forces a 10px padding inside a 12px or 16px card:
   - $12\text{px} - 10\text{px} = 2\text{px}$ (never let this become 2px square corners!).
   - Clamp to the $R_{\text{floor}}$ of 6px–8px.
4. **Never Square Corners**:
   No nested interactive element, badge, or input should ever end up with square or near-square corners due to subtraction.

---

## 3. Three Worked Examples

### Example 1: Standard Card Nesting (Concentric Subtraction)
- **Container**: Outer card with $R_{\text{outer}} = 24\text{px}$, border width = $1\text{px}$, inner padding = $8\text{px}$.
- **Distance**: $d = 8\text{px} + 1\text{px} = 9\text{px}$.
- **Calculation**: $R_{\text{inner}} = 24\text{px} - 9\text{px} = 15\text{px}$.
- **Check**: Distance $9\text{px} < \frac{1}{2}(24\text{px}) = 12\text{px}$. Normal subtraction applies.
- **Result**: Child element has `border-radius: 15px`. The curve is perfectly concentric.

### Example 2: 10px Spacing Grid with Moderate Gap (Floor Clamp)
- **Container**: Card with $R_{\text{outer}} = 16\text{px}$, border width = $1\text{px}$, inner padding = $10\text{px}$ (10px grid).
- **Distance**: $d = 10\text{px} + 1\text{px} = 11\text{px}$.
- **Raw Subtraction**: $16\text{px} - 11\text{px} = 5\text{px}$ (too sharp).
- **Floor**: $R_{\text{floor}} = \max(8\text{px}, \frac{16}{2}\text{px}) = 8\text{px}$.
- **Calculation**: $R_{\text{inner}} = \max(8\text{px}, 5\text{px}) = 8\text{px}$.
- **Result**: Child receives `border-radius: 8px` instead of collapsing to 5px.

### Example 3: 10px Spacing Grid on 12px Card (Exception Clamping)
- **Container**: Compact card with $R_{\text{outer}} = 12\text{px}$, border width = $1\text{px}$, inner padding = $10\text{px}$ (10px grid).
- **Distance**: $d = 10\text{px} + 1\text{px} = 11\text{px}$.
- **Raw Subtraction**: $12\text{px} - 11\text{px} = 1\text{px}$ (effectively square corner).
- **Floor**: $R_{\text{floor}} = \max(6\text{px}\dots8\text{px}, \frac{12}{2}\text{px}) = 6\text{px}\dots8\text{px}$.
- **Calculation**: $R_{\text{inner}} = \max(8\text{px}, 1\text{px}) = 8\text{px}$.
- **Result**: Child retains a smooth 6px–8px radius, preserving the organic design feel.

---

## 4. Implementation in Code

### CSS Custom Properties (`src/app/globals.css`)
Containers define `--radius-outer` and `--pad`. The inner radius is automatically computed and clamped:

```css
:root {
  --radius-outer: 20px;
  --pad: 10px;
  --radius-floor: max(8px, calc(var(--radius-outer) * 0.5));
  --radius-inner: max(var(--radius-floor), calc(var(--radius-outer) - var(--pad)));
}

.nested-child,
.rounded-nested {
  border-radius: var(
    --radius-inner,
    max(
      var(--radius-floor, max(8px, calc(var(--radius-outer, 20px) * 0.5))),
      calc(var(--radius-outer, 20px) - var(--pad, 10px))
    )
  );
}

/* 10px Grid Container Presets */
.radius-container-2xl {
  --radius-outer: 24px;
  --pad: 20px;
  --radius-floor: max(10px, calc(var(--radius-outer) * 0.5));
  --radius-inner: max(var(--radius-floor), calc(var(--radius-outer) - var(--pad)));
  border-radius: var(--radius-outer);
}

.radius-container-xl {
  --radius-outer: 20px;
  --pad: 10px;
  --radius-floor: max(8px, calc(var(--radius-outer) * 0.5));
  --radius-inner: max(var(--radius-floor), calc(var(--radius-outer) - var(--pad)));
  border-radius: var(--radius-outer);
}

.radius-container-lg {
  --radius-outer: 16px;
  --pad: 10px;
  --radius-floor: max(8px, calc(var(--radius-outer) * 0.5));
  --radius-inner: max(var(--radius-floor), calc(var(--radius-outer) - var(--pad)));
  border-radius: var(--radius-outer);
}

.radius-container-md {
  --radius-outer: 12px;
  --pad: 10px;
  --radius-floor: max(8px, calc(var(--radius-outer) * 0.5));
  --radius-inner: max(var(--radius-floor), calc(var(--radius-outer) - var(--pad)));
  border-radius: var(--radius-outer);
}
```

### TypeScript Helper (`src/components/nested-radius.tsx`)
```tsx
import { NestedRadius, NestedChild, getNestedRadius } from "@/components/nested-radius";

// Function helper
const innerR = getNestedRadius(24, 10); // 14px

// JSX wrapper
<NestedRadius outer={24} pad={20}>
  <NestedChild className="border p-4">
    Concentric Inner Content
  </NestedChild>
</NestedRadius>
```

---

## 5. Component Refactoring Audit

| Component | Container | Child Element | Radius Applied |
|---|---|---|---|
| **Booking Wizard** | `.radius-container-2xl` | Time slot buttons, continue/confirm buttons, recap card, 7-day strip, inputs | `rounded-nested` |
| **Confirmation Screen** | `.radius-container-2xl` | Details card, copy button, action buttons | `rounded-nested` |
| **Barber Cards** | `.radius-container-xl` | Profile images, buttons, status pills | `rounded-nested` / concentric ring |
| **Bookings Manager** | `.radius-container-2xl` | Search inputs, submit button, time left banner, receipt modal | `rounded-nested` |
| **Admin Login** | `.radius-container-2xl` | Access code input, error box, unlock button | `rounded-nested` |
| **Admin Dashboard** | `.radius-container-2xl` / `.radius-container-xl` | Appointment cards, status dropdowns, settings cards, action buttons | `rounded-nested` |
| **Admin Modals** | `.radius-container-2xl` | Receipt lightbox, BarberModal, SystemConfirmModal, BarberScheduleModal | `rounded-nested` |
| **Hours & Location** | `.radius-container-2xl` | Today highlight row, icon pills, get directions / call buttons | `rounded-nested` |
| **Navigation & CTA** | Header menu / Hero | Mobile nav links, Book Appointment button | `rounded-nested` / `rounded-xl` |
