FROM golang:1.23-alpine AS builder

WORKDIR /src
COPY go.mod ./
COPY cmd ./cmd

RUN go mod tidy && CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o /out/voice-gateway ./cmd/server

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
COPY --from=builder /out/voice-gateway /usr/local/bin/voice-gateway

EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/voice-gateway"]
