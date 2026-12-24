# Android phone setup guide (bank SMS)

An Android phone sends its Bank of Baroda SMS to the tracker, using a free app called **Incoming
SMS to URL forwarder**. After setup nobody has to tap anything: a payment SMS arrives, and the
payment appears in the tracker.

| Message | What the tracker does |
|---|---|
| UPI payment, ATM withdrawal | Saves it |
| Anything else that looks like a payment, including money coming in | Keeps it for 7 days, with long numbers masked, under **Automation → Needs a look** |
| OTP | The filter you add below keeps it on the phone. If one gets through, the tracker ignores most of them; the rest wait under **Needs a look** with the code hidden or masked |
| Any other bank message | Ignores it; nothing is kept |
| SMS from anyone else | Never leaves the phone |

This guide was written from version 2.4.0 of the forwarder. It **hasn't been tried on a real phone
yet**, so a screen may look a little different.

You need:

- The Android phone, and about 20 minutes.
- The second login. If it doesn't exist yet, create it first: see
  [A second login](../../README.md#a-second-login).
- This page open **on that phone**, so you can copy the exact values instead of typing them.

Wherever you see `YOUR-DOMAIN`, use the tracker's own address.

## 1. Check the sender's name

1. Open the phone's Messages app.
2. Open a payment SMS from Bank of Baroda.
3. Look at the sender at the top. It should be two capital letters, then `-BOBSMS`, for example
   `JK-BOBSMS-S`. The first two letters can change.

If it looks different, stop here and tell me the sender's name. The rule below wouldn't match it.

## 2. Install the forwarder

It isn't in the Play Store, because Google doesn't allow this kind of app there. Install it from
F-Droid, a store for open-source apps.

1. In the phone's browser, open `https://f-droid.org`.
2. Tap **Download F-Droid** and open the downloaded file.
3. If Android says the browser can't install apps, allow it in the screen that opens, then go back.
4. Tap **Install**.
5. Tap [this link to the forwarder](https://f-droid.org/packages/tech.bogomolov.incomingsmsgateway/).
   If Android asks, open it with **F-Droid**. If it opens in the browser instead, open F-Droid
   yourself and search for the name in the next step. Don't download the app from the browser.
6. Check the name: **Incoming SMS to URL forwarder**.
7. Tap **Install**. If Android asks, allow F-Droid to install apps.

The app appears on the phone as **Sms Forwarder**.

### If Play Protect warns you

Play Protect is Google's virus checker. This app reads SMS and sends them to a web address, which
is also what SMS-stealing apps do, so a warning is expected. The difference is that you choose
the address. Go on only if you installed it from F-Droid as above.

1. Tap **More details**, then **Install anyway**.
2. If there's no such choice, open the **Play Store** → your profile picture → **Play Protect** →
   the settings gear.
3. Turn off **Scan apps with Play Protect**.
4. Install the app from F-Droid again.
5. **Turn Scan apps with Play Protect back on straight away.** Don't leave it off.

## 3. Give it permission

1. Open **Sms Forwarder**.
2. When it asks about SMS messages, tap **Allow**.
3. When it asks about notifications, tap **Allow**.

You should see "No forwarding rules yet" and a **+** button, and a small **F** icon in the status bar.

If Android says the setting is restricted: open the phone's **Settings** → **Apps** → **Sms
Forwarder** → **⋮** → **Allow restricted settings**. Then allow SMS under **Permissions** there.

## 4. Let it run in the background

1. Open the phone's **Settings** → **Apps** → **Sms Forwarder** → **Battery**.
2. Choose **Unrestricted**.

Some phones (Xiaomi, for example) also have an **Autostart** switch for each app. Turn it on.

## 5. Create the key

The key decides which login the payments go to, so create it in the **second login**, not yours.

1. In the phone's browser, open `https://YOUR-DOMAIN`.
2. If it's already signed in, tap **Sign out**.
3. Sign in with the **second login's** email.
4. Tap **Settings** and scroll to **Phone keys**.
5. **New key name**: type `Android phone`.
6. **Used by**: choose **Android SMS forwarder (send only)**.
7. Tap **Create key**.

You should see a **Key** starting with `etk_`, and an **Endpoint**. The key is shown only once, so
leave this page open until step 6 is done.

This key can only send. It can't read any payments.

## 6. Add the rule

In **Sms Forwarder**, tap **+**. Fill in the form from top to bottom. Copy and paste each value
exactly, with no spaces before or after.

1. **Sender (number or text)**. Never use `*` here: it would send every SMS on the phone.

   ```
   ^[A-Z]{2}-BOBSMS
   ```

2. **Sender is a regular expression**: turn it **on**.
3. **Text filter (regex, optional)**. This keeps OTPs on the phone.

   ```
   (?is)^(?!.*(\bOTP\b|one[- ]time password))
   ```

4. Compare the text filter with the line above, character by character. If it's mistyped, the app
   gives no warning and may send OTPs too.
5. **Webhook URL**: paste the **Endpoint** from step 5. It looks like this:

   ```
   https://YOUR-DOMAIN/api/ingest/shortcut
   ```

6. Tap **Advanced parameters** to open the rest of the form.
7. **Sim Slot** (only on phones with two SIMs): leave it on **any**.
8. **Json Payload Template**: delete what's there and paste this. Don't add anything around
   `%text%`: the tracker can only read a message that starts exactly as the bank sent it.

   ```
   {"kind":"sms","text":"%text%","sender":"%from%"}
   ```

9. **Headers**: delete what's there and paste this.

   ```
   {"Authorization":"Bearer etk_YOUR_KEY"}
   ```

10. In that line, replace `etk_YOUR_KEY` with the **Key** from step 5. Keep the word `Bearer`, one
    space, and all the quote marks.
11. **Number of retries**: leave it at 10.
12. Leave all of these **off**:
    - **Ignore SSL/TLS certificate errors**
    - **Chunked Mode (vs Fixed Length)**
    - **Store failed messages for retry**
    - **Local network mode (no internet check)**
    - **Sign with HMAC-SHA-256**

Don't close the form yet. (The app's own **Settings** screen also has **Enable heartbeat**. It's off
to begin with; leave it off.)

## 7. Test it and save

1. Tap **Test**. You should see a short message: `success`.
2. Tap **Add**. The rule appears in the list, with its switch on.
3. In the tracker, open **Settings → Phone keys**. "Android phone" should be marked **Send only**
   and show that it was just used.

If you see `error` instead, check the Webhook URL, the key and the phone's internet, then tap
**Test** again.

The test proves only that the address and key work. It sends the words "test message", which the
tracker ignores, and it **doesn't check the sender or the text filter**. The next step does.

## 8. Check the first real SMS

1. Make a small UPI payment from the Bank of Baroda account.
2. Wait for the bank's SMS.
3. In the tracker, still in the second login, open **Transactions**.

You should see the payment, with the payee's UPI ID as its name. The bank's SMS doesn't give a
shop name.

4. The next time an OTP arrives from the bank, check that nothing new appears under
   **Transactions** or **Automation → Needs a look**.
5. The next day, check that a new payment still arrives. This shows that the phone isn't stopping
   the app.

## If a payment doesn't appear

| Check | What it means |
|---|---|
| **Automation → Needs a look**, in the second login | If the SMS is there, sending works but the tracker can't read that format yet. Tell me: it's the sample needed to add it |
| The other login's **Transactions** | If it's there, the key was made in the wrong login. Revoke it, and repeat step 5 and the **Headers** line |
| The sender's name in Messages | It must look like the one in step 1 |
| Does the SMS contain the word OTP, even as "never share your OTP"? | The filter keeps it on the phone. Add that payment by hand and tell me |
| The **F** icon in the status bar | If it's gone, open Sms Forwarder, and check step 4 |
| Google Messages → settings → **RCS chats** | The app only sees ordinary SMS. Turn RCS off if the bank's messages arrive as chats |
| Sms Forwarder → **⋮** → **Syslog** | `response code: 401` means the key is wrong or revoked |

If the phone is offline, the app waits and sends the SMS later. If the tracker itself is down, it
keeps trying for nearly three hours, then gives up; add those payments by hand.

## If the phone is lost, sold or replaced

1. Sign in to the second login on any device.
2. Open **Settings → Phone keys**.
3. Next to "Android phone", tap **Revoke**. The phone can't send anything from that moment.

When changing phones, revoke the old key even if you restored the app from a backup: the backup
has the same key in it, so the old phone could still send. Then create a new key (step 5) and put
it in the **Headers** line on the new phone (step 6).

The key is stored inside the forwarder app. Never share a screenshot of the rule, or a file made
with the app's **Export** button: both can contain the key.

## Answering what the payments were for

Nothing to set up. The reviewer's **Explain payments** Shortcut also asks about the second login's
payments. See [Two logins](explain-shortcut.md#two-logins).
