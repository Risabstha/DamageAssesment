import { useNavigate } from "react-router-dom";
import AccountSettingsForm from "../../components/common/AccountSettings";
import { updateAdminPassword, updateAdminProfile } from "../../api/Auth/AdminAuth";
import { useAdmin } from "../../utils/AdminContext";

export default function AccountSettings({ onClose }: { onClose: () => void }) {
  const { admin, updateAdminUsername, clearAdmin } = useAdmin();
  const navigate = useNavigate();
  if (!admin) return null;

  return (
    <AccountSettingsForm
      account={admin}
      updateProfile={updateAdminProfile}
      updatePassword={updateAdminPassword}
      onProfileUpdated={updateAdminUsername}
      onPasswordUpdated={() => {
        clearAdmin();
        navigate("/admin", { replace: true });
      }}
      onClose={onClose}
    />
  );
}
