# NEXORA liquid motion implementation notes

Reviewed 26 November 2026. No animation dependency was installed and no simulation package was bundled.

## Candidate review

| Candidate | License and inspected cost/scope | Decision |
| --- | --- | --- |
| [PavelDoGreat WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) | MIT. Its inspected `script.js` is about 50.6 KB and 1,646 lines. It implements a GPU fluid simulation and is designed as a continuously interactive canvas. | Do not ship a full-screen simulation in the app shell: it would consume GPU time between pointer gestures. Use brief CSS ripples with a four-ripple cap and no render loop. |
| [Motion](https://github.com/motiondivision/motion) | MIT. Already present in `package.json`, but not imported by application source before this task. It provides springs, gestures, layout, and scroll effects; importing its runtime would add client code. | Use browser CSS transitions/keyframes for small transforms, without a new runtime import. |
| [Liquid Glass Components](https://github.com/jcm-developer/liquid-glass-components) | MIT, zero-dependency copyable components. Its main technique is SVG refraction/specular lighting for glass surfaces. | Not adopted: the requested effect is water-like interaction rather than more glass surfaces, and global displacement/refraction is costly on dense reading/editing screens. |
| [Vizzele UI](https://vizzele-ui.vercel.app/) | MIT. Its site advertises 4.3 kB per button and documents a zero-dependency core plus React and CSS packages. It provides broader spring/gesture effects. | Not installed. The existing app needs only small control feedback; custom CSS avoids bringing additional package code and theme tokens into NEXORA. |
| [OGL](https://github.com/oframe/ogl) | Unlicense. Its README estimates 29 kB minified+gzipped for core, math, and extras; the library exposes low-level WebGL primitives. | Not adopted: a shader/canvas would add GPU and lifecycle complexity where finite CSS effects meet the current interaction goals. |

## Runtime constraints

- One shared fixed overlay handles pointer ripples; it has `pointer-events: none`, and each ripple is removed after 620 ms. At most four ripple nodes exist at a time.
- Ripples are limited to interactive controls and skip editors, text fields, canvases, and Smart Board surfaces.
- Hover/press treatments animate transforms, opacity, and shadow only. There are no React animation-frame updates, page-wide SVG filters, scroll hijacking, or continuously running WebGL contexts.
- `prefers-reduced-motion` disables the added motion. Touch uses the same short pointer ripple; hover-only icon and card feedback is desktop-only.
- Build output is checked after the change; see the task report for the measured bundle and build result.
