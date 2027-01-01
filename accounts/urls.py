from django.urls import path

from . import api

urlpatterns = [
    path("auth/signup/", api.SignupView.as_view(), name="api-signup"),
    path("auth/signin/", api.SigninView.as_view(), name="api-signin"),
    path("auth/signout/", api.SignoutView.as_view(), name="api-signout"),
    path("auth/local-reset/", api.LocalPasswordResetView.as_view(),
         name="api-local-reset"),
    path("auth/status/", api.AuthStatusView.as_view(), name="api-auth-status"),
    path("me/", api.MeView.as_view(), name="api-me"),
    path("me/recovery-code/", api.RecoveryCodeView.as_view(), name="api-recovery-code"),
    path("me/password/", api.MyPasswordView.as_view(), name="api-my-password"),
    path("me/profile/", api.ProfileView.as_view(), name="api-profile"),
    path("onboard/", api.OnboardView.as_view(), name="api-onboard"),
    path("invites/", api.InviteListCreateView.as_view(), name="api-invites"),
    path("invites/<int:pk>/", api.InviteDetailView.as_view(), name="api-invite-detail"),
    path("invites/lookup/", api.InviteLookupView.as_view(), name="api-invite-lookup"),
    path("invites/accept/", api.InviteAcceptView.as_view(), name="api-invite-accept"),
    path("household/", api.HouseholdView.as_view(), name="api-household"),
    path("household/reset/", api.HouseholdResetView.as_view(), name="api-household-reset"),
    path("members/", api.MemberCreateView.as_view(), name="api-member-create"),
    path("members/<int:pk>/", api.MemberRoleView.as_view(), name="api-member-role"),
    path("members/<int:pk>/credentials/", api.MemberCredentialsView.as_view(),
         name="api-member-credentials"),
    path("sync/backup/", api.DatabaseBackupView.as_view(), name="api-db-backup"),
    path("sync/backups/", api.AutomaticBackupsView.as_view(), name="api-db-backups"),
    path("sync/backup-folder/", api.SecondBackupFolderView.as_view(),
         name="api-db-backup-folder"),
    path("phone-access/", api.PhoneAccessView.as_view(), name="api-phone-access"),
    path("sync/restore/", api.DatabaseRestoreView.as_view(), name="api-db-restore"),
    path("sync/restore-saved/", api.SavedBackupRestoreView.as_view(), name="api-db-restore-saved"),
]