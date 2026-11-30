#include "CustomSkinDialog.h"

#include <QComboBox>
#include <QFile>
#include <QFileDialog>
#include <QFileInfo>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QHttpMultiPart>
#include <QHttpPart>
#include <QImageReader>
#include <QLabel>
#include <QMessageBox>
#include <QNetworkReply>
#include <QPixmap>
#include <utility>
#include <QNetworkRequest>
#include <QPushButton>
#include <QVBoxLayout>
#include <QJsonDocument>
#include <QJsonObject>
#include <QUrl>

CustomSkinDialog::CustomSkinDialog(MinecraftAccountPtr account, QWidget* parent)
    : QDialog(parent), m_account(std::move(account))
{
    setWindowTitle(tr("Manage Custom Skin"));
    setMinimumWidth(380);
    auto* root = new QVBoxLayout(this);
    m_preview = new QLabel(tr("No skin selected"), this);
    m_preview->setAlignment(Qt::AlignCenter);
    m_preview->setMinimumSize(192, 192);
    m_preview->setStyleSheet("QLabel { border: 1px solid palette(mid); border-radius: 8px; }");
    root->addWidget(m_preview);
    auto* form = new QFormLayout;
    m_model = new QComboBox(this);
    m_model->addItem(tr("Classic (Steve)"), "classic");
    m_model->addItem(tr("Slim (Alex)"), "slim");
    m_model->setCurrentIndex(qMax(0, m_model->findData(m_account->accountData()->customSkinModel)));
    form->addRow(tr("Model"), m_model);
    root->addLayout(form);
    auto* buttons = new QHBoxLayout;
    auto* select = new QPushButton(tr("Choose PNG…"), this);
    m_upload = new QPushButton(tr("Upload Skin"), this);
    m_upload->setEnabled(false);
    buttons->addWidget(select);
    buttons->addWidget(m_upload);
    root->addLayout(buttons);
    m_status = new QLabel(this);
    m_status->setWordWrap(true);
    root->addWidget(m_status);
    connect(select, &QPushButton::clicked, this, &CustomSkinDialog::chooseSkin);
    connect(m_upload, &QPushButton::clicked, this, &CustomSkinDialog::uploadSkin);
}

void CustomSkinDialog::chooseSkin()
{
    const auto file = QFileDialog::getOpenFileName(this, tr("Choose Minecraft skin"), QString(), tr("PNG images (*.png)"));
    if (file.isEmpty()) return;
    QImageReader reader(file);
    reader.setDecideFormatFromContent(true);
    const auto image = reader.read();
    if (image.isNull() || reader.format().toLower() != "png" || image.width() != 64 ||
        (image.height() != 64 && image.height() != 32)) {
        QMessageBox::warning(this, tr("Invalid skin"), tr("Choose a valid 64×64 or legacy 64×32 PNG skin."));
        return;
    }
    m_file = file;
    m_preview->setPixmap(QPixmap::fromImage(image).scaled(192, 192, Qt::KeepAspectRatio, Qt::FastTransformation));
    m_status->setText(QFileInfo(file).fileName());
    m_upload->setEnabled(true);
}

void CustomSkinDialog::uploadSkin()
{
    if (!m_account || m_file.isEmpty() || m_account->accountType() != AccountType::CustomSkin) return;
    QFile* file = new QFile(m_file);
    if (!file->open(QIODevice::ReadOnly)) {
        m_status->setText(tr("Could not read the selected file."));
        file->deleteLater();
        return;
    }
    const auto* accountData = m_account->accountData();
    QUrl base(accountData->customAuthServer);
    base.setPath(base.path().isEmpty() ? "/" : base.path() + (base.path().endsWith('/') ? "" : "/"));
    const auto endpoint = base.resolved(QUrl("api/user/skin"));
    QNetworkRequest request(endpoint);
    request.setRawHeader("Authorization", QByteArray("Bearer ") + accountData->accessToken().toUtf8());
    auto* multipart = new QHttpMultiPart(QHttpMultiPart::FormDataType);
    QHttpPart skinPart;
    skinPart.setHeader(QNetworkRequest::ContentDispositionHeader,
                       QVariant("form-data; name=\"file\"; filename=\"skin.png\""));
    skinPart.setHeader(QNetworkRequest::ContentTypeHeader, QVariant("image/png"));
    skinPart.setBodyDevice(file);
    file->setParent(multipart);
    multipart->append(skinPart);
    QHttpPart modelPart;
    modelPart.setHeader(QNetworkRequest::ContentDispositionHeader, QVariant("form-data; name=\"model\""));
    modelPart.setBody(m_model->currentData().toString().toUtf8());
    multipart->append(modelPart);
    m_upload->setEnabled(false);
    m_status->setText(tr("Uploading…"));
    m_reply = m_network.post(request, multipart);
    multipart->setParent(m_reply);
    connect(m_reply, &QNetworkReply::finished, this, &CustomSkinDialog::uploadFinished);
}

void CustomSkinDialog::uploadFinished()
{
    if (!m_reply) return;
    const auto reply = m_reply;
    m_reply = nullptr;
    const auto bytes = reply->readAll();
    const auto error = reply->error();
    const auto errorString = reply->errorString();
    reply->deleteLater();
    m_upload->setEnabled(true);
    if (error != QNetworkReply::NoError) {
        m_status->setText(tr("Upload failed: %1").arg(errorString));
        return;
    }
    const auto json = QJsonDocument::fromJson(bytes).object();
    if (!json.value("success").toBool()) {
        m_status->setText(json.value("errorMessage").toString(tr("The server rejected the skin.")));
        return;
    }
    m_account->accountData()->customSkinModel = json.value("model").toString("classic");
    emit m_account->changed();
    m_status->setText(tr("Skin uploaded successfully. Restart Minecraft to refresh the skin."));
}
