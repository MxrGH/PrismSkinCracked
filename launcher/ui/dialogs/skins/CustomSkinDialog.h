#pragma once
#include <QDialog>
#include <QNetworkAccessManager>
#include <QPointer>
#include <QString>

#include "minecraft/auth/MinecraftAccount.h"

class QLabel;
class QPushButton;
class QComboBox;
class QNetworkReply;

class CustomSkinDialog final : public QDialog {
    Q_OBJECT
public:
    explicit CustomSkinDialog(MinecraftAccountPtr account, QWidget* parent = nullptr);
private slots:
    void chooseSkin();
    void uploadSkin();
    void uploadFinished();
private:
    MinecraftAccountPtr m_account;
    QNetworkAccessManager m_network;
    QString m_file;
    QLabel* m_preview = nullptr;
    QLabel* m_status = nullptr;
    QComboBox* m_model = nullptr;
    QPushButton* m_upload = nullptr;
    QPointer<QNetworkReply> m_reply;
};
