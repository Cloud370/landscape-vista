import { useTranslation } from "react-i18next";
import { demoCredentials } from "@/mocks/handlers";

interface DemoLoginProps {
  disabled: boolean;
  onFill: (username: string, password: string) => void;
}

export default function DemoLogin({ disabled, onFill }: DemoLoginProps) {
  const { t } = useTranslation();
  return (
    <button
      type="button" disabled={disabled} data-slot="demo-fill"
      className="min-h-8 cursor-pointer rounded-badge text-muted outline-accent hover:text-accent focus-visible:outline-2"
      onClick={() => onFill(demoCredentials.username, demoCredentials.password)}
    >
      {t("auth.fillDemo")}
    </button>
  );
}
