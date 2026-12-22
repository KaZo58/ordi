Ordi keeps your contracts, insurance policies and subscriptions in one place: what you pay each month, and when you have to cancel.

## Android

Download the file `ordi-<version>.apk` below, open it on your phone and allow the installation. It needs Android 8.0 or newer. To update, install the new file over the old one; your entries are kept.

The APK is signed with this key (SHA-256):

`20:51:D5:11:4D:E8:DD:1F:DC:D3:EE:74:8B:94:62:8D:E7:82:AD:02:52:D3:63:71:92:A2:36:63:EA:E0:27:4D`

## Your own server

```sh
docker run -d --name ordi --restart unless-stopped \
  -p 8080:8080 -v ordi-data:/data ghcr.io/kazo58/ordi:latest
docker logs ordi
```

The log shows the access token for connecting your devices. Put the server behind HTTPS before you use it with the Android app, see the README.
