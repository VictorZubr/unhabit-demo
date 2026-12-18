from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def episode_day(
    pressed: datetime, timezone: str, received: datetime, start: date
) -> date:
    if (
        not received - timedelta(seconds=30)
        <= pressed
        <= received + timedelta(seconds=2)
    ):
        raise ValueError("Press timestamp outside the allowed window")
    try:
        day = pressed.astimezone(ZoneInfo(timezone)).date()
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise ValueError("Unknown timezone") from error
    if day < start:
        raise ValueError("Episode precedes habit start")
    return day
