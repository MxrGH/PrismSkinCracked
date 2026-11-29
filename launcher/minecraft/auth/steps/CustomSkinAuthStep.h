#pragma once
#include "minecraft/auth/AuthStep.h"
#include <QNetworkAccessManager>
#include <QNetworkReply>

class CustomSkinAuthStep final : public AuthStep {
    Q_OBJECT
public:
    explicit CustomSkinAuthStep(AccountData* data, bool refresh);
    void perform() override;
    QString describe() override;
    void abort() override;
private:
    void requestFinished();
    QNetworkAccessManager m_network;
    QNetworkReply* m_reply = nullptr;
    bool m_refresh = false;
};
