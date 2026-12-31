// Google's Material Symbols `notifications` and `notifications_active`. See THIRD_PARTY_NOTICES.md.
const BELL =
  "M192-216v-72h48v-240q0-87 53.5-153T432-763v-53q0-20 14-34t34-14q20 0 34 14t14 34v53q85 16 138.5 82T720-528v240h48v72H192Zm288-276Zm-.21 396Q450-96 429-117.15T408-168h144q0 30-21.21 51t-51 21ZM312-288h336v-240q0-70-49-119t-119-49q-70 0-119 49t-49 119v240Z";
const WAVES = "M96-528q0-88.39 35.5-162.19Q167-764 230-818l51 50q-52 43-82.5 105.5T168-528H96Zm696 0q0-73-30.5-135.5T678-769l52-51q62 53 98 128.5T864-528h-72Z";
const SLASH = "M140-880 880-140l-51 51L89-829Z";

const icon = (path: string) => () => (
  <svg aria-hidden="true" fill="currentColor" height={20} viewBox="0 -960 960 960" width={20}>
    <path d={path} />
  </svg>
);
export const BellIcon = icon(BELL);
export const BellOnIcon = icon(WAVES + BELL);
export const BellOffIcon = icon(SLASH + BELL);
