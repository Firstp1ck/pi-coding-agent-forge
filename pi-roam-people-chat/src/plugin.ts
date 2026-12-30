// The maker of the plugin's names, in a module that imports nothing of the plugin's, so no import cycle starts here.

import { plugin } from "@earendil-works/pi-roam/v1";

export const peopleChatPlugin = plugin("firstpick.people-chat");
