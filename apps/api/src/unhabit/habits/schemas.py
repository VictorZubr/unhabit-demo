from datetime import date
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, StringConstraints

Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)
]
Definition = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]
Plan = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)
]


class HabitInput(BaseModel):
    operationId: UUID
    name: Name
    definition: Definition
    plan: Plan


class HabitPlan(BaseModel):
    id: UUID
    name: str
    definition: str
    plan: str
    startDate: date
