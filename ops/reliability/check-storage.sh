#!/usr/bin/env bash
set -eu
available_kib=$(df -Pk / | awk 'NR==2 {print $4}')
used_percent=$(df -Pk / | awk 'NR==2 {print $5}')
if [ "$available_kib" -lt 3145728 ]; then
  logger -p daemon.warning -t outdeck-storage "Low disk space: available_kib=$available_kib used=$used_percent; inspect build cache and backup retention."
  printf '%s WARNING available_kib=%s used=%s\n' "$(date -u +%FT%TZ)" "$available_kib" "$used_percent"
else
  printf '%s OK available_kib=%s used=%s\n' "$(date -u +%FT%TZ)" "$available_kib" "$used_percent"
fi
