#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
refs="$root/references"
mkdir -p "$refs"

declare -A urls=(
  [jeffmer]=https://github.com/jeffmer/WatchApps.git
  [fanoush]=https://github.com/fanoush/ds-d6.git
  [espruino]=https://github.com/espruino/Espruino.git
  [bangleapps]=https://github.com/espruino/BangleApps.git
  [loadercore]=https://github.com/espruino/EspruinoAppLoaderCore.git
  [docs]=https://github.com/espruino/EspruinoDocs.git
  [hrs3603_reference]=https://github.com/moyitai/5.26-sdk-1.0.2--integrate.git
  [daflasherfiles]=https://github.com/atc1441/DaFlasherFiles.git
  [magic3_dafit]=https://github.com/atc1441/Magic3_DaFit.git
  [ewatches]=https://github.com/yngv27/EWatches.git
  [eucwatch]=https://github.com/enaon/eucWatch.git
)

for name in "${!urls[@]}"; do
  path="$refs/$name"
  if [[ -d "$path/.git" ]]; then
    git -C "$path" fetch --tags --prune
  else
    git clone "${urls[$name]}" "$path"
  fi
done

{
  printf 'name\turl\thead\tlicense_files\n'
  for name in $(printf '%s\n' "${!urls[@]}" | sort); do
    path="$refs/$name"
    license=$(find "$path" -maxdepth 2 -type f \( -iname 'LICENSE*' -o -iname 'COPYING*' \) -printf '%P,' | sed 's/,$//')
    printf '%s\t%s\t%s\t%s\n' "$name" "${urls[$name]}" "$(git -C "$path" rev-parse HEAD)" "$license"
  done
} > "$refs/REVISIONS.tsv"
