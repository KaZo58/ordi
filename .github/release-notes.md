Ordi keeps your contracts, insurance policies and subscriptions in one place: what you pay each month, and when you have to cancel.

## New in 0.7

- **Suggestions from your bank transactions**: Ordi finds regular payments and sorts them into contracts, insurance and subscriptions. You choose what to add and can correct the sorting; Ordi remembers it.
- **Transactions from a file**: works without a server. Download a CSV or CAMT file in your online banking and open it under Settings > Bank accounts. Ordi reads it on your device only and does not store it.
- **Connected bank accounts** (optional): your own server fetches balances and transactions through Enable Banking, read only. The setup leads you through three steps. The server needs version 0.7.
- **New licence**: from this version on, Ordi is published under the GNU AGPL 3.0 with author attribution. Earlier versions stay under the MIT licence.

## New in 0.6

- **Reminders** before a cancellation deadline or the end of an entry, and before payments if you like. Switch them on under Settings > Reminders, on each device where you want them. The Android app works without a server. In a browser you need to be signed in to an Ordi server with version 0.6 or newer, which sends the reminders encrypted through the push service of the browser maker.
- **Profile button** next to the button for adding entries.
- **Notice at the top** while no server is connected and your entries are stored on this device only. You can close it.

## New in 0.5

- **Update check in the Android app**: look for a new version under Settings > App updates, or turn on the automatic check once a day. It is off by default, because it contacts GitHub.

## New in 0.4

- **Profiles**: keep entries for different people or homes apart, for example your parents or a second household.
- **Accounts instead of an access token**: sign in with a name and password. One server can have several accounts. The administrator creates them with a random password and can reset it.
- Devices stay signed in until you sign out.

**Updating your own server from 0.3 or older:** your entries move to the account `admin`, and your access token becomes its password. Connected devices stay connected. Please change the password afterwards, and update the app on all your devices.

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

The log shows the name and password of the first account. Put the server behind HTTPS before you use it with the Android app, see the README.
