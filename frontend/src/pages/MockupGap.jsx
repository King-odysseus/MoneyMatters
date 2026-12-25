import { Link } from "react-router-dom";
import { Button, Card, CardBody, Chip } from "@heroui/react";
import { PageHead } from "../components/ui";

// These screens are deliberately explicit about their data status. The static
// mockup uses sample values, so rendering those values in the live app would
// make financial information look real when no household-scoped API exists.
export default function MockupGap({ title, description, backend, nextStep }) {
  return (
    <>
      <PageHead title={title} sub={description}>
        <Chip color="warning" variant="flat">Backend work needed</Chip>
      </PageHead>
      <Card shadow="md" radius="lg" className="max-w-3xl">
        <CardBody className="gap-4 p-6">
          <div>
            <h2 className="text-lg font-bold">This screen is mapped, but not enabled</h2>
            <p className="mt-2 text-sm text-default-500">
              The mockup defines the layout, but the live app does not yet have a
              household-scoped model and API for this feature. Sample figures are
              intentionally not shown here.
            </p>
          </div>
          <div className="rounded-xl bg-default-100 p-4 text-sm">
            <p className="font-semibold">Required backend work</p>
            <p className="mt-1 text-default-500">{backend}</p>
          </div>
          <p className="text-sm text-default-500">{nextStep}</p>
          <div className="flex flex-wrap gap-2">
            <Button as={Link} to="/" color="primary" radius="full">
              Back to dashboard
            </Button>
            <Button as={Link} to="/configuration" variant="flat" radius="full">
              Open configuration
            </Button>
          </div>
        </CardBody>
      </Card>
    </>
  );
}
