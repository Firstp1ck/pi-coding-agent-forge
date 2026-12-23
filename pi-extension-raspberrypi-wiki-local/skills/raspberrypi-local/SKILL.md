---
name: raspberrypi-local
description: Answer Raspberry Pi and Pico questions from the local official documentation - Raspberry Pi OS, Imager, config.txt, GPIO, HATs, rpicam and Picamera2, NVMe, USB and network boot, EEPROM, Compute Module, RP2040 and RP2350 SDK and MicroPython. Not for general Linux server security or network faults.
license: MIT
---

# Raspberry Pi Documentation Local Wiki

Use the local official documentation before web sources. Many guides online still describe older models and OS releases, and their paths and tool names no longer apply.

## Identify the board and OS

The Pi is usually a different machine from the one you are working on. Check where the shell runs before reading local files as evidence, and run diagnostics over SSH if access is already set up:

```bash
ssh <pi> 'tr -d "\0" </proc/device-tree/model; echo; . /etc/os-release; echo "$PRETTY_NAME"; uname -m; vcgencmd get_throttled'
```

Without access, ask for the model and the OS release, or state the ones you assume. Do not assume other Linux boards behave like Raspberry Pi OS.

- Boot files are in `/boot/firmware/` from Bookworm on, and in `/boot/` before. An edit to the wrong file has no effect.
- `get_throttled` returning anything other than `0x0` points to power or heat. Bits 0 to 3 mean now, bits 16 to 19 mean since boot. Check this before blaming software for random crashes, USB dropouts or failed NVMe drives.

## Find the passage

With the wiki tools: `raspberrypi_wiki_search` (`limit: 5`, snippets off), then `raspberrypi_wiki_extract` with an exact heading from `raspberrypi_wiki_sections`. Ask for 40 to 80 headings, and for 2 to 5 sections with 4000 to 8000 characters. Use `raspberrypi_wiki_related` for linked topics, and `raspberrypi_wiki_read` only when no heading fits. Without them:

```bash
rg -n 'BOOT_ORDER' ~/.raspberrypiwiki/documentation/asciidoc -g '*.adoc'
```

Top-level files such as `computers/remote-access.adoc` only include others; read the file in the subdirectory. Useful terms:

| Topic | Search for |
| --- | --- |
| Camera | `rpicam`, `Picamera2`, `camera_auto_detect` (not `raspistill` or `libcamera-still`) |
| GPIO from the shell | `pinctrl` (replaces `raspi-gpio`) |
| Boot order, NVMe | `BOOT_ORDER`, `boot-nvme`, `PCIE_PROBE` |
| Display and overlays | `dtoverlay`, `dtparam`, KMS; `computers/legacy_config_txt/` does not apply to the KMS driver |
| Pico | `pico-sdk`, `rp2040`, `rp2350`, `PICO_BOARD` |

An extract with `truncated: true` or a non-zero `omittedSectionCount` is partial, so say so when it lowers your confidence. If the copy is missing, name `/raspberrypi-wiki-local-setup` and use the official online documentation. After an update, run `/raspberrypi-wiki-smoke-test`.

## Changes

Ask before editing boot files, changing the EEPROM or boot order, writing or partitioning a disk, installing packages, or opening remote access. Give the way back with each boot change: a copy of the old file, and how to edit the card from another computer if the Pi does not start.

- Use `apt` for normal firmware updates. `rpi-update` installs pre-release firmware and is only for testing.
- Shut down and disconnect power before changing wires, a HAT or a camera cable. GPIO pins use 3.3 V; 5 V on a pin can destroy the board.
- Before an image is written, have the target disk confirmed by size and model, not only by its device name.

## Answer

Give the setting, command or cause first and say which models and OS releases it applies to. Separate what the documentation says from what was measured on the board. If the local passage does not settle the question, try other search terms, related pages or the official online documentation, or ask for the missing board or OS details and state what remains unverified. Then cite:

```txt
Source: ~/.raspberrypiwiki/documentation/asciidoc/computers/raspberry-pi/boot-nvme.adoc - NVMe SSD boot
```
