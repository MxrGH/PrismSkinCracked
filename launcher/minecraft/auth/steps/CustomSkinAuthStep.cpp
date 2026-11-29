#include "CustomSkinAuthStep.h"
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkRequest>
#include <QUrl>

CustomSkinAuthStep::CustomSkinAuthStep(AccountData* data, bool refresh)
    : AuthStep(data), m_refresh(refresh)
{
}

QString CustomSkinAuthStep::describe()
{
    return m_refresh ? tr("Refreshing custom account") : tr("Signing in to custom skin server");
}

void CustomSkinAuthStep::perform()
{
    QUrl base(m_data->customAuthServer);
    if (!base.isValid() || base.scheme() != "https" || base.host().isEmpty()) {
        emit finished(AccountTaskState::STATE_FAILED_HARD, tr("The custom authentication server URL must use HTTPS."));
        return;
    }
    base.setPath(base.path().isEmpty() ? "/" : base.path() + (base.path().endsWith('/') ? "" : "/"));
    const auto endpoint = base.resolved(QUrl(m_refresh ? "authserver/refresh" : "authserver/authenticate"));
    QJsonObject body;
    if (m_refresh) {
        body.insert("refreshToken", m_data->yggdrasilToken.refresh_token);
        body.insert("clientToken", m_data->yggdrasilToken.extra.value("clientToken").toString());
    } else {
        body.insert("username", m_data->customUsername);
        body.insert("password", m_data->customPassword);
        body.insert("clientToken", m_data->yggdrasilToken.extra.value("clientToken").toString());
        body.insert("agent", QJsonObject{{"name", "Minecraft"}, {"version", 1}});
    }
    if ((m_refresh && m_data->yggdrasilToken.refresh_token.isEmpty()) ||
        (!m_refresh && (m_data->customUsername.isEmpty() || m_data->customPassword.isEmpty()))) {
        emit finished(AccountTaskState::STATE_FAILED_HARD, tr("Custom account credentials are missing. Please sign in again."));
        return;
    }

    QNetworkRequest request(endpoint);
    request.setHeader(QNetworkRequest::ContentTypeHeader, "application/json");
    request.setRawHeader("Accept", "application/json");
    m_reply = m_network.post(request, QJsonDocument(body).toJson(QJsonDocument::Compact));
    connect(m_reply, &QNetworkReply::finished, this, &CustomSkinAuthStep::requestFinished);
}

void CustomSkinAuthStep::requestFinished()
{
    if (!m_reply) return;
    const auto reply = m_reply;
    m_reply = nullptr;
    const auto payload = reply->readAll();
    const auto networkError = reply->error();
    const auto errorText = reply->errorString();
    reply->deleteLater();
    if (networkError != QNetworkReply::NoError) {
        emit finished(AccountTaskState::STATE_FAILED_SOFT,
                      tr("Custom authentication request failed: %1").arg(errorText));
        return;
    }
    QJsonParseError parseError{};
    const auto document = QJsonDocument::fromJson(payload, &parseError);
    if (parseError.error != QJsonParseError::NoError || !document.isObject()) {
        emit finished(AccountTaskState::STATE_FAILED_SOFT, tr("The custom authentication server returned invalid JSON."));
        return;
    }
    const auto object = document.object();
    const auto access = object.value("accessToken").toString();
    const auto refresh = object.value("refreshToken").toString();
    const auto selected = object.value("selectedProfile").toObject();
    const auto id = selected.value("id").toString().remove('-');
    const auto name = selected.value("name").toString();
    if (access.isEmpty() || id.size() != 32 || name.isEmpty()) {
        emit finished(AccountTaskState::STATE_FAILED_HARD, object.value("errorMessage").toString(
                          tr("The server response did not contain a valid Minecraft profile.")));
        return;
    }
    m_data->yggdrasilToken.token = access;
    if (!refresh.isEmpty()) m_data->yggdrasilToken.refresh_token = refresh;
    m_data->yggdrasilToken.issueInstant = QDateTime::currentDateTimeUtc();
    m_data->yggdrasilToken.notAfter = m_data->yggdrasilToken.issueInstant.addSecs(24 * 3600);
    m_data->yggdrasilToken.validity = Validity::Certain;
    m_data->yggdrasilToken.extra.insert("clientToken", object.value("clientToken").toString());
    m_data->minecraftProfile.id = id;
    m_data->minecraftProfile.name = name;
    m_data->minecraftProfile.validity = Validity::Certain;
    m_data->minecraftEntitlement.canPlayMinecraft = true;
    m_data->minecraftEntitlement.ownsMinecraft = true;
    m_data->minecraftEntitlement.validity = Validity::Certain;
    m_data->customPassword.clear();
    m_data->customUsername = name;
    emit finished(AccountTaskState::STATE_WORKING, tr("Custom account authenticated."));
}

void CustomSkinAuthStep::abort()
{
    if (m_reply) m_reply->abort();
}
