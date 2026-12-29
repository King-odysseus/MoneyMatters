// Bridge for Tailwind's `@plugin` directive, which expects a default-exported
// plugin function. @heroui/theme/plugin only exports the named `heroui`
// factory, so call it here and export the resulting plugin as default.
import { heroui } from "@heroui/theme/plugin";

export default heroui();