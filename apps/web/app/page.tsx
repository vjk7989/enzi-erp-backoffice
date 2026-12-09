import { Button, Card, CardContent, CardHeader, CardTitle } from "@enzi/ui";

export default function Home() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">Enzi ERP</h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Button>Get started</Button>
        </CardContent>
      </Card>
    </main>
  );
}
