FROM caddy:2.11.9-builder AS build
RUN xcaddy build v2.11.8-0.20261124074919-679806f92d49
FROM caddy:2.11.9@sha256:4851e54a46b206517c574821bb5cc67f170d2156041e9fbc4c9193b45e84a75b
RUN apk upgrade --no-cache
COPY --from=build /usr/bin/caddy /usr/bin/caddy
