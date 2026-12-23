# Sending app emails from a Microsoft 365 shared mailbox

The app emails invites, password resets and reminders. The simplest, free way is a **shared mailbox**
(for example `no-reply@intervoltelectric.com`). A shared mailbox needs no licence and has no password,
so the app does not log in to it with SMTP. Instead it sends through **Microsoft Graph** using an
app registration in Entra ID. (Microsoft is also retiring SMTP username/password sign-in for
Exchange Online, so Graph is the long-term option anyway.)

## 1. IT: create the shared mailbox

Microsoft 365 admin center → **Teams & groups → Shared mailboxes → Add a shared mailbox**.
Name it e.g. *Intervolt Electric* (this is the name people see as the sender) and give it the address
`no-reply@intervoltelectric.com`. Nothing else is needed. No licence, no password.

## 2. IT: register the app in Entra ID

1. Entra admin center → **Identity → Applications → App registrations → New registration**.
   Name: `Intervolt ECMS mail`. Supported account types: *this organization only*. No redirect URI.
2. On the app's **Overview** page, copy the **Application (client) ID** and **Directory (tenant) ID**.
   Also open **Enterprise applications**, find the same app and copy its **Object ID**
   (needed in step 3; it is different from the one on the App registration page).
3. **Certificates & secrets → New client secret**. Pick an expiry (e.g. 24 months, put a reminder
   in the calendar to renew it). Copy the secret **Value** right away; it is shown only once.

## 3. IT: let the app send only as that one mailbox

Do **not** add `Mail.Send` under *API permissions* in Entra. That grant would let the app send as
*every* mailbox in the company. Instead, give it the permission in Exchange, limited to the shared
mailbox (Microsoft's "RBAC for Applications"). In PowerShell with the ExchangeOnlineManagement module:

```powershell
Connect-ExchangeOnline

# The app, as Exchange sees it (AppId = client ID, ObjectId = Enterprise application Object ID)
New-ServicePrincipal -AppId <client-id> -ObjectId <enterprise-app-object-id> -DisplayName "Intervolt ECMS mail"

# A scope that matches only the shared mailbox
New-ManagementScope -Name "Intervolt ECMS mailbox" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'no-reply@intervoltelectric.com'"

# Allow the app to send mail, only within that scope
New-ManagementRoleAssignment -App <client-id> -Role "Application Mail.Send" -CustomResourceScope "Intervolt ECMS mailbox"

# Check: should say InScope = True for the shared mailbox, False for anyone else
Test-ServicePrincipalAuthorization -Identity <client-id> -Resource no-reply@intervoltelectric.com
```

It can take up to about 30 minutes for the permission to start working.

**Already granted `Mail.Send` in Entra with admin consent?** That also works, as long as it is limited
with an Application Access Policy (otherwise the app can send as anyone):

```powershell
New-DistributionGroup -Name "ECMS mail senders" -Type Security -Members no-reply@intervoltelectric.com
New-ApplicationAccessPolicy -AppId <client-id> -PolicyScopeGroupId "ECMS mail senders" -AccessRight RestrictAccess -Description "Intervolt ECMS sends only as no-reply"
Test-ApplicationAccessPolicy -Identity no-reply@intervoltelectric.com -AppId <client-id>   # Granted
Test-ApplicationAccessPolicy -Identity someone.else@intervoltelectric.com -AppId <client-id>   # Denied
```

Microsoft's guide: https://learn.microsoft.com/exchange/permissions-exo/application-rbac

## 4. Put the values in the app's `.env`

```
M365_TENANT_ID=<directory (tenant) id>
M365_CLIENT_ID=<application (client) id>
M365_CLIENT_SECRET=<client secret value>
M365_SENDER=no-reply@intervoltelectric.com
```

Leave the `SMTP_` lines blank (if both are filled in, Microsoft 365 is used). Restart the app:

```bash
docker compose up -d
```

## 5. Test it

In the app, go to **Users**, invite a test person (or resend an invite) to your own email address.
If it does not arrive, check the app's log:

```bash
docker compose logs app jobs | grep "\[email\]"
```

| Error in the log | What it means |
|---|---|
| `Microsoft sign-in failed (400/401) invalid_client` | Client secret is wrong or expired |
| `Microsoft sign-in failed ... AADSTS90002` / tenant not found | Tenant ID is wrong |
| `sendMail failed (403) ErrorAccessDenied` | Step 3 is not done yet, not active yet (wait 30 min), or the scope does not match the mailbox address |
| `sendMail failed (404)` | `M365_SENDER` is not the shared mailbox's exact address |

Copies of sent emails are kept in the shared mailbox's **Sent Items**, so the office can open the
mailbox in Outlook to see what went out.
