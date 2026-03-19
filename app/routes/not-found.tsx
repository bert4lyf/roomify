import {useNavigate} from "react-router";
import Button from "../../components/ui/Button";

export default function NotFound() {
  const navigate = useNavigate();

  return (
    <main className="p-8 min-h-screen flex flex-col items-center justify-center text-center">
      <h1 className="text-4xl font-bold mb-4">404</h1>
      <p className="mb-6">
        We couldn&apos;t find that page. Try going back to the homepage.
      </p>
      <Button onClick={() => navigate("/")}>Back to Home</Button>
    </main>
  );
}
