"""Periodic restarts only apply to running services in this container."""
from app.services import viewing
from app.services.schedule_config_service import load_schedule_anchors
from app.services.system_services_service import ServiceNotManagedError, SystemServicesService


def restart_if_idle(name: str, minutes: int):
    # A job can spend time waiting in the maintenance queue after a settings edit.
    if getattr(load_schedule_anchors(), f'{name}_restart_minutes') != minutes:
        return {'status': 'disabled'}
    if viewing.watching():
        return {'status': 'deferred', 'message': 'Playback or recording is active.'}
    try:
        return SystemServicesService().scheduled_restart(name)
    except ServiceNotManagedError:
        return {'status': 'skipped', 'message': 'Service is stopped or not managed here.'}
