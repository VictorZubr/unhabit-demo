from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from unhabit.access.http import SESSION_COOKIE, AccessHttp
from unhabit.access.schemas import AccessResult, EmailInput, SessionResult, VerifyInput
from unhabit.access.service import Actor


def access_router(http: AccessHttp) -> APIRouter:
    router = APIRouter(prefix="/api")
    actor_required = Depends(http.actor)

    @router.get("/session")
    def current_session(request: Request, response: Response) -> SessionResult:
        return http.read_session(request, response)

    @router.post("/session/logout", status_code=204, dependencies=[actor_required])
    def logout(request: Request, response: Response) -> None:
        http.logout(request, response)

    @router.post("/access/request")
    def request_code(
        body: EmailInput, actor: Annotated[Actor, actor_required]
    ) -> AccessResult:
        return http.access.send(body.email, actor, replace=False)

    @router.post("/access/replace")
    def replace_code(
        body: EmailInput, actor: Annotated[Actor, actor_required]
    ) -> AccessResult:
        return http.access.send(body.email, actor, replace=True)

    @router.post("/access/verify")
    def verify_code(
        body: VerifyInput, response: Response, actor: Annotated[Actor, actor_required]
    ) -> AccessResult:
        result, token = http.access.verify(body.email, body.code, actor)
        if token is not None:
            http.cookie(response, SESSION_COOKIE, token)
        return result

    return router
