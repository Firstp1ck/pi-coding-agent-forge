Answer Raspberry Pi and Pico questions from the official documentation, online first with an offline fallback - Raspberry Pi OS, Imager, config.txt, GPIO, HATs, rpicam and Picamera2, NVMe, USB and network boot, EEPROM, Compute Module, RP2040 and RP2350 SDK and MicroPython. Not for general Linux server security or network faults.

Many guides online still describe older models and OS releases. Their paths and tool names no longer apply.

## Target and sources

The Pi is usually a different machine from the one you are working on. Check where the shell runs before you read local files as evidence. If read-only access to the Pi is already set up, read `/proc/device-tree/model`, `/etc/os-release`, `uname -m` and `vcgencmd get_throttled`. Without access, ask for the model and OS release, or state the ones you assume. Do not assume that other Linux boards behave like Raspberry Pi OS.

- Official: `www.raspberrypi.com/documentation/`, `datasheets.raspberrypi.com` and `pip.raspberrypi.com` for datasheets, and the documentation source at `github.com/raspberrypi/documentation`.
- The website can refuse automated requests with a 403. The same text is in the source repository, where `raw.githubusercontent.com/raspberrypi/documentation/` serves one file at a known branch or commit.
- Boot files are in `/boot/firmware/` from Bookworm on, and in `/boot/` before. An edit to the wrong file has no effect.
- `get_throttled` returning anything other than `0x0` points to power or heat. Bits 0 to 3 mean now, bits 16 to 19 mean since boot. Check this before you blame software for random crashes, USB dropouts or failed NVMe drives.

---

The local copy is the AsciiDoc source in `~/.raspberrypiwiki/documentation/asciidoc/`. Its licence is in `~/.raspberrypiwiki/LICENSE.md`. Top-level files such as `computers/remote-access.adoc` only include others, so read the file in the subdirectory. Datasheets, SDK reference pages and images are not searched.

| Topic | Search for |
| --- | --- |
| Camera | `rpicam`, `Picamera2`, `camera_auto_detect` (not `raspistill` or `libcamera-still`) |
| GPIO from the shell | `pinctrl` (replaces `raspi-gpio`) |
| Boot order, NVMe | `BOOT_ORDER`, `boot-nvme`, `PCIE_PROBE` |
| Display and overlays | `dtoverlay`, `dtparam`, KMS. `computers/legacy_config_txt/` does not apply to the KMS driver |
| Pico | `pico-sdk`, `rp2040`, `rp2350`, `PICO_BOARD` |

If you cannot run the helper, search only `*.adoc` in that directory with the host's file search for one literal term, which avoids the large images. Do not follow links out of it. Open at most five pages.

---

## Safety

Ask before you edit boot files, change the EEPROM or boot order, write or partition a disk, install packages or open remote access. Give the way back with each boot change: a copy of the old file, and how to edit the card from another computer if the Pi does not start.

- Use `apt` for normal firmware updates. `rpi-update` installs pre-release firmware and is only for testing.
- Shut down and disconnect power before you change wires, a HAT or a camera cable. GPIO pins use 3.3 V. 5 V on a pin can destroy the board.
- Before an image is written, have the target disk confirmed by size and model, not only by its device name.
- Say which models and OS releases a setting applies to.
