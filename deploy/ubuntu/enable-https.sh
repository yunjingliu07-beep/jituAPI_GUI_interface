#!/usr/bin/env bash
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo.' >&2; exit 1; }
domain=${1:-preview.imagemeow.top}
mode=${2:-}
[[ "$domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$domain" == *.* && "$domain" != *..* ]] || { echo 'Invalid domain.' >&2; exit 1; }
grep -qxF "PUBLIC_ORIGIN=https://$domain" /etc/image-meow/server.env || { echo 'Domain does not match the backend configuration.' >&2; exit 1; }
case "$mode" in
    '') hosts=("$domain") ;;
    --stage-workspaces|--workspaces)
        [[ "$domain" == imagemeow.top ]] || { echo 'Workspaces use imagemeow.top.' >&2; exit 1; }
        hosts=("$domain" "chat.$domain" "canvas.$domain")
        ;;
    *) echo 'Use --stage-workspaces or --workspaces for the production subdomains.' >&2; exit 1 ;;
esac

templates=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
config=/etc/nginx/sites-available/image-meow.conf
staging=/etc/nginx/conf.d/image-meow-workspaces-acme.conf
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

if [[ "$mode" == --stage-workspaces ]]; then
    if grep -Fq "server_name chat.$domain;" "$config" && grep -Fq "server_name canvas.$domain;" "$config"; then
        echo 'Both workspace domains already have HTTP certificate validation routes.'
        exit
    fi
    for host in "${hosts[@]:1}"; do
        sed "s/__DOMAIN__/$host/g" "$templates/nginx-http.conf"
    done > "$scratch/config"
    if [[ -f "$staging" ]]; then cp "$staging" "$scratch/staging"; fi
    install -m 0644 "$scratch/config" "$staging"
    if ! nginx -t || ! systemctl reload nginx; then
        if [[ -f "$scratch/staging" ]]; then install -m 0644 "$scratch/staging" "$staging"; else rm -f "$staging"; fi
        exit 1
    fi
    echo 'HTTP certificate validation enabled for both workspace domains.'
    exit
fi

[[ -s /etc/letsencrypt/live/$domain/fullchain.pem && -s /etc/letsencrypt/live/$domain/privkey.pem ]] || { echo 'Obtain the HTTPS certificate with Certbot first.' >&2; exit 1; }
for host in "${hosts[@]}"; do
    openssl x509 -in "/etc/letsencrypt/live/$domain/fullchain.pem" -noout -checkhost "$host" |
        grep -Fxq "Hostname $host does match certificate" || { echo "The HTTPS certificate must cover $host." >&2; exit 1; }
    sed -e "s/__DOMAIN__/$host/g" -e "s/__CERT_NAME__/$domain/g" "$templates/nginx-https.conf"
done > "$scratch/config"

cp "$config" "$scratch/previous"
if [[ "$mode" == --workspaces && -f "$staging" ]]; then mv "$staging" "$scratch/staging"; fi
install -m 0644 "$scratch/config" "$config"
if ! nginx -t || ! systemctl reload nginx; then
    install -m 0644 "$scratch/previous" "$config"
    if [[ -f "$scratch/staging" ]]; then mv "$scratch/staging" "$staging"; fi
    exit 1
fi
printf 'HTTPS enabled for %s\n' "${hosts[@]}"
