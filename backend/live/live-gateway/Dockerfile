FROM golang:1.24-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /live-gateway .

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /live-gateway /live-gateway
EXPOSE 8100
USER nonroot
ENTRYPOINT ["/live-gateway"]
