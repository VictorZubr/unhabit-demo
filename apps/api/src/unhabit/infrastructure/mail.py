from collections.abc import Callable
from contextlib import closing
from email.message import EmailMessage
from smtplib import SMTP

from unhabit.infrastructure.settings import Settings

type Mail = Callable[[str, str], None]


def smtp_mail(settings: Settings) -> Mail:
    def send(email: str, code: str) -> None:
        message = EmailMessage()
        message["From"] = settings.smtp_from
        message["To"] = email
        message["Subject"] = "Код входа в Unhabit"
        message.set_content(f"Код входа в Unhabit: {code}")
        with closing(SMTP(settings.smtp_host, settings.smtp_port, timeout=5)) as smtp:
            smtp.send_message(message)

    return send
