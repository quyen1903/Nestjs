import { z } from "zod";

export const productFormSchema = z.object({
  name: z.string().min(3, "Product name is required.").max(100),
  intro: z.string().min(10, "Intro should describe the product.").max(200),
  description: z.string().min(20, "Description is required.").max(1500),
  brandId: z.string().min(1, "Choose a brand."),
  brand: z.string(),
  categoryId: z.string().min(1, "Choose a category."),
  category: z.string(),
  price: z.coerce.number().int("Price must be a whole dollar amount.").min(1, "Price must be at least $1."),
  stock: z.coerce.number().int().min(0, "Stock cannot be negative."),
  image: z
    .string()
    .url("Enter a valid image URL.")
    .startsWith("https://", "Image URL must start with https://.")
    .max(200, "Image URL must be 200 characters or fewer."),
  isPublished: z.boolean().default(false)
});

export type ProductFormValues = z.infer<typeof productFormSchema>;
