import { useApp } from '../../../lib/app';
import { Soon } from '../../../ui/Soon';

export default function S() {
  const { x } = useApp();
  return <Soon title={x.tabs.coach} root />;
}
